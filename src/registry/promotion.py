"""Décision de promotion et entraînement déclenché par POST /train.

should_promote() : C3. train_and_promote() : tâche R2. Conventions : docs/conventions_mlflow.md.
"""

import logging
import math
import numbers
from dataclasses import dataclass
from typing import Any, Literal

import mlflow
from mlflow import MlflowClient
from mlflow.exceptions import MlflowException

from ..training import PipelineResult, load_config, load_contract, run_pipeline
from ..training.config import CONFIG_PATH, CONTRACT_PATH
from .conventions import (
    CONFIG_ARTIFACT_PATH,
    CONTRACT_ARTIFACT_PATH,
    DECISION_PROMOTED,
    DECISION_REJECTED,
    TAG_DECISION,
    TAG_PROTOCOL,
    TRAIN_EXPERIMENT,
    VERSION_TAG_CONTRACT,
    VERSION_TAG_DECISION_THRESHOLD,
    VERSION_TAG_ROC_AUC,
    model_alias,
    model_name,
    train_run_name,
)
from .tracking import experiment_id, log_params_and_metrics, log_sklearn_model

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class TrainResult:
    """Résultat de train_and_promote(), avec exactement les champs de TrainResponse.

    POST /train (A3) le renvoie tel quel : src/api/schemas.py contrôle les valeurs.

    Attributs
        status : promoted ou rejected, comme le tag decision du run.
        run_id : identifiant du run MLflow de l'entraînement.
        metric_name : métrique de promotion du protocole (roc_auc).
        metric_value : sa valeur sur la validation 2014.
        promotion_threshold : seuil de promotion lu dans config/training.yaml.
        promoted : True si le modèle est devenu @champion.
        model_version : numéro de la nouvelle version si le modèle est promu, sinon None.
        decision_threshold : seuil de décision choisi sur la validation.
    """

    status: Literal["promoted", "rejected"]
    run_id: str
    metric_name: str
    metric_value: float
    promotion_threshold: float
    promoted: bool
    model_version: str | None
    decision_threshold: float


def should_promote(metric_value: float, threshold: float, greater_is_better: bool = True) -> bool:
    """Règle de promotion du §6 du cahier des charges.

    Le modèle est promu si sa métrique atteint le seuil : metric_value >= threshold, ou
    metric_value <= threshold quand une valeur plus basse est meilleure. La seule métrique de
    promotion du protocole est la ROC-AUC (C2) : les deux valeurs sont donc entre 0 et 1.

    Paramètres
        metric_value : métrique de promotion du modèle sur la validation
            (PipelineResult.metric_value).
        threshold : seuil de promotion (promotion.threshold de config/training.yaml).
        greater_is_better : promotion.greater_is_better du même fichier. Vrai pour la ROC-AUC.

    Renvoie
        True si le modèle doit être promu.

    Lève
        TypeError si metric_value ou threshold n'est pas un nombre réel (un texte lu dans un
        fichier mal écrit, par exemple), ou si greater_is_better n'est pas un booléen.
        ValueError si metric_value ou threshold n'est pas entre 0 et 1 (NaN et l'infini
        compris) : c'est alors un fichier mal écrit, pas une ROC-AUC.
    """
    for name, value in (("metric_value", metric_value), ("threshold", threshold)):
        if isinstance(value, bool) or not isinstance(value, numbers.Real):
            raise TypeError(f"{name} doit être un nombre réel, pas {value!r}.")
        if not math.isfinite(value):
            raise ValueError(f"{name} doit être un nombre fini, pas {value!r}.")
        if not 0 <= value <= 1:
            raise ValueError(f"{name} doit être entre 0 et 1, comme une ROC-AUC, pas {value!r}.")
    if not isinstance(greater_is_better, bool):
        raise TypeError(f"greater_is_better doit être un booléen, pas {greater_is_better!r}.")
    if greater_is_better:
        return bool(metric_value >= threshold)
    return bool(metric_value <= threshold)


def train_and_promote(preset: str = "default") -> TrainResult:
    """Entraîne un préréglage, enregistre le run dans credit-train, puis promeut le modèle ou le refuse.

    run_pipeline(preset=preset) lit la table d'entraînement. Le modèle est promu si
    should_promote() accepte sa métrique de validation et si ses variables sont celles du
    contrat de données : l'API (A2) refuse de servir un autre modèle. Le préréglage faible, qui
    n'utilise que deux variables, est donc toujours refusé. Le run train-<preset> reçoit les
    paramètres, les métriques, le modèle avec sa signature, le contrat, le protocole et le tag
    protocole.

    Promu : une fois le run fermé, son modèle devient une version de model_name(), créée avec
    ses tags (decision_threshold, roc_auc_val, contract_version), puis l'alias @champion passe
    sur elle. L'API ne trouve donc jamais un champion sans seuil, et un run qui n'a pas pu être
    fermé ne laisse pas de version. Refusé : aucune version n'est créée, l'alias ne bouge pas,
    et un avertissement est écrit dans les logs. Le tag decision du run n'est posé qu'ensuite :
    si la promotion échoue en route, le run n'a pas de tag decision. Si c'est l'écriture de ce
    tag qui échoue, la décision est déjà appliquée (l'alias a peut-être bougé) : une erreur est
    écrite dans les logs et le résultat est renvoyé quand même, pour que POST /train dise ce qui
    a été fait.

    Paramètres
        preset : préréglage de POST /train (default, rapide ou faible).

    Renvoie
        Un TrainResult, que POST /train renvoie tel quel.

    Lève
        L'exception de run_pipeline() si l'entraînement échoue, celle de MLflow si le serveur
        ne répond pas pendant l'enregistrement du run ou de la version. L'alias n'a alors pas bougé.
        ValueError si le seuil de décision n'est pas un nombre fini entre 0 et 1 : aucun run
        n'est enregistré, puisque le modèle ne pourrait pas être servi.
    """
    cfg = load_config()
    promotion = cfg["promotion"]
    result = run_pipeline(preset=preset, cfg=cfg)
    _check_decision_threshold(result)
    promoted = should_promote(result.metric_value, promotion["threshold"], promotion["greater_is_better"])
    outside_contract = _features_outside_contract(result.model)
    if promoted and outside_contract:
        promoted = False
        logger.warning(
            "train_and_promote : %s atteint le seuil, mais ses variables ne sont pas celles du contrat "
            "(%s) : l'API ne pourrait pas le servir.",
            result.preset, outside_contract,
        )
    status = DECISION_PROMOTED if promoted else DECISION_REJECTED

    with mlflow.start_run(
        experiment_id=experiment_id(TRAIN_EXPERIMENT),
        run_name=train_run_name(result.preset),
        tags={TAG_PROTOCOL: str(cfg["protocol_version"])},
    ) as run:
        log_params_and_metrics(result)
        mlflow.log_artifact(str(CONTRACT_PATH), artifact_path=CONTRACT_ARTIFACT_PATH)
        mlflow.log_artifact(str(CONFIG_PATH), artifact_path=CONFIG_ARTIFACT_PATH)
        model_info = log_sklearn_model(result.model, result.input_example)

    version = _promote(model_info.model_uri, result) if promoted else None
    _record_decision(run.info.run_id, status)
    if promoted:
        logger.info(
            "train_and_promote : %s promu (%s %.4f, seuil %.4f), %s version %s sous @%s.",
            result.preset, result.metric_name, result.metric_value, promotion["threshold"], model_name(), version,
            model_alias(),
        )
    else:
        logger.warning(
            "train_and_promote : %s refusé (%s %.4f, seuil %.4f) : aucune version, @%s inchangé.",
            result.preset, result.metric_name, result.metric_value, promotion["threshold"], model_alias(),
        )
    return TrainResult(
        status=status,
        run_id=run.info.run_id,
        metric_name=result.metric_name,
        metric_value=float(result.metric_value),
        promotion_threshold=float(promotion["threshold"]),
        promoted=promoted,
        model_version=version,
        decision_threshold=float(result.decision_threshold),
    )


def _check_decision_threshold(result: PipelineResult) -> None:
    """Refuse un seuil de décision que load_champion() ne pourrait pas lire : NaN, infini ou hors de [0, 1]."""
    threshold = result.decision_threshold
    if isinstance(threshold, bool) or not isinstance(threshold, numbers.Real):
        raise ValueError(f"Seuil de décision de {result.preset} illisible : {threshold!r}.")
    if not (math.isfinite(threshold) and 0 <= threshold <= 1):
        raise ValueError(
            f"Seuil de décision de {result.preset} invalide : {threshold!r}. Il doit être un nombre fini entre 0 et 1."
        )


def _features_outside_contract(model: Any) -> str:
    """Écart entre les variables du modèle et celles du contrat, vide s'il n'y en a pas.

    Les variables sont lues sur le modèle (feature_names_in_), comme le font load_champion() et
    l'API. L'API compare les deux ensembles, sans tenir compte de l'ordre, et refuse un modèle qui
    en a d'autres : c'est la même règle.
    """
    names = getattr(model, "feature_names_in_", None)
    if names is None:
        return "le modèle ne donne pas ses variables (feature_names_in_)"
    features = {str(name) for name in names}
    expected = {feature["name"] for feature in load_contract()["features"]}
    missing, extra = sorted(expected - features), sorted(features - expected)
    parts = []
    if missing:
        parts.append(f"absentes du modèle : {', '.join(missing)}")
    if extra:
        parts.append(f"absentes du contrat : {', '.join(extra)}")
    return " ; ".join(parts)


def _record_decision(run_id: str, status: str) -> None:
    """Pose le tag decision sur le run, une fois la décision appliquée.

    Une panne de MLflow à ce moment n'est pas levée : la version et l'alias sont peut-être déjà en
    place, et POST /train doit renvoyer ce qui a été fait. Seul le type de l'erreur est écrit dans
    les logs, son message pouvant contenir l'adresse du serveur.
    """
    try:
        MlflowClient().set_tag(run_id, TAG_DECISION, status)
    except MlflowException as error:
        logger.error(
            "train_and_promote : décision %s appliquée, mais le tag %s n'a pas pu être écrit sur le run %s (%s).",
            status, TAG_DECISION, run_id, type(error).__name__,
        )


def _promote(model_uri: str, result: PipelineResult) -> str:
    """Crée la version du modèle d'un run fermé, avec ses tags, puis déplace l'alias sur elle.

    Renvoie le numéro de la nouvelle version.
    """
    name = model_name()
    tags = {
        VERSION_TAG_DECISION_THRESHOLD: str(result.decision_threshold),
        VERSION_TAG_ROC_AUC: str(result.metric_value),
    }
    if result.contract_version is not None:
        tags[VERSION_TAG_CONTRACT] = str(result.contract_version)
    version = str(mlflow.register_model(model_uri, name, tags=tags).version)
    MlflowClient().set_registered_model_alias(name, model_alias(), version)
    return version
