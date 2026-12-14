"""Décision de promotion et entraînement déclenché par POST /train.

should_promote() : C3, puis la comparaison au @champion en place. train_and_promote() : tâche R2.
Conventions : docs/conventions_mlflow.md.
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
from .champion import ChampionMetric, champion_metric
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
        champion_metric_value : métrique du @champion en place au moment de la décision, celle à
            battre, ou None s'il n'y avait pas de champion ou si c'était le modèle factice (tag
            factice=oui), sans tag roc_auc_val : seul le seuil a alors décidé.
        promoted : True si le modèle est devenu @champion.
        model_version : numéro de la nouvelle version si le modèle est promu, sinon None.
        decision_threshold : seuil de décision choisi sur la validation.
    """

    status: Literal["promoted", "rejected"]
    run_id: str
    metric_name: str
    metric_value: float
    promotion_threshold: float
    champion_metric_value: float | None
    promoted: bool
    model_version: str | None
    decision_threshold: float


def should_promote(
    metric_value: float,
    threshold: float,
    greater_is_better: bool = True,
    champion_value: float | None = None,
) -> bool:
    """Règle de promotion : le seuil du §6 du cahier des charges, puis le @champion en place.

    Le modèle doit d'abord atteindre le seuil : metric_value >= threshold, ou metric_value <=
    threshold quand une valeur plus basse est meilleure. S'il y a un champion, il doit en plus
    faire strictement mieux que lui : un modèle égal au champion n'en prend pas la place, et un
    modèle moins bon ne le remplace jamais, même au-dessus du seuil. La seule métrique de
    promotion du protocole est la ROC-AUC (C2) : toutes les valeurs sont donc entre 0 et 1.

    Paramètres
        metric_value : métrique de promotion du modèle sur la validation
            (PipelineResult.metric_value).
        threshold : seuil de promotion (promotion.threshold de config/training.yaml).
        greater_is_better : promotion.greater_is_better du même fichier. Vrai pour la ROC-AUC.
        champion_value : métrique du @champion en place, mesurée sur la même validation
            (champion_metric()). None s'il n'y a pas de champion : seul le seuil décide.

    Renvoie
        True si le modèle doit être promu.

    Lève
        TypeError si metric_value, threshold ou champion_value n'est pas un nombre réel (un
        texte lu dans un fichier mal écrit, par exemple), ou si greater_is_better n'est pas un
        booléen.
        ValueError si l'une de ces valeurs n'est pas entre 0 et 1 (NaN et l'infini compris) :
        ce n'est alors pas une ROC-AUC.
    """
    values = [("metric_value", metric_value), ("threshold", threshold)]
    if champion_value is not None:
        values.append(("champion_value", champion_value))
    for name, value in values:
        if isinstance(value, bool) or not isinstance(value, numbers.Real):
            raise TypeError(f"{name} doit être un nombre réel, pas {value!r}.")
        if not math.isfinite(value):
            raise ValueError(f"{name} doit être un nombre fini, pas {value!r}.")
        if not 0 <= value <= 1:
            raise ValueError(f"{name} doit être entre 0 et 1, comme une ROC-AUC, pas {value!r}.")
    if not isinstance(greater_is_better, bool):
        raise TypeError(f"greater_is_better doit être un booléen, pas {greater_is_better!r}.")
    if greater_is_better:
        return bool(metric_value >= threshold and (champion_value is None or metric_value > champion_value))
    return bool(metric_value <= threshold and (champion_value is None or metric_value < champion_value))


def train_and_promote(preset: str = "default") -> TrainResult:
    """Entraîne un préréglage, enregistre le run dans credit-train, puis promeut le modèle ou le refuse.

    run_pipeline(preset=preset) lit la table d'entraînement. Juste avant la décision,
    champion_metric() lit la ROC-AUC du @champion en place. Le modèle est promu si
    should_promote() accepte sa métrique de validation (seuil atteint, et champion battu s'il y en
    a un) et si ses variables sont celles du contrat de données : l'API (A2) refuse de servir un
    autre modèle. Le préréglage faible, qui n'utilise que deux variables, est donc toujours
    refusé. Le run train-<preset> reçoit les paramètres, les métriques, le modèle avec sa
    signature, le contrat, le protocole et le tag protocole.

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
        ne répond pas pendant la lecture du champion, ou pendant l'enregistrement du run ou de
        la version. L'alias n'a alors pas bougé.
        ValueError si le seuil de décision n'est pas un nombre fini entre 0 et 1 : aucun run
        n'est enregistré, puisque le modèle ne pourrait pas être servi.
        UnreadableChampionMetricError (une ValueError) si le @champion en place n'est pas le
        modèle factice et n'a pas de tag roc_auc_val lisible : la ROC-AUC à battre est
        inconnue, donc aucun run n'est enregistré et l'alias ne bouge pas.
    """
    cfg = load_config()
    promotion = cfg["promotion"]
    threshold, greater_is_better = promotion["threshold"], promotion["greater_is_better"]
    result = run_pipeline(preset=preset, cfg=cfg)
    _check_decision_threshold(result)
    champion = champion_metric()
    champion_value = None if champion is None else champion.value
    promoted = should_promote(result.metric_value, threshold, greater_is_better, champion_value)
    outside_contract = _features_outside_contract(result.model)
    if promoted and outside_contract:
        promoted = False
        logger.warning(
            "train_and_promote : %s passe la règle de promotion, mais ses variables ne sont pas celles "
            "du contrat (%s) : l'API ne pourrait pas le servir.",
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
    compared = f"{result.metric_name} {result.metric_value:.4f}, seuil {threshold:.4f}, {_champion_label(champion)}"
    if promoted:
        logger.info(
            "train_and_promote : %s promu (%s), %s version %s sous @%s.",
            result.preset, compared, model_name(), version, model_alias(),
        )
    else:
        reason = _rejection_reason(result.metric_value, threshold, greater_is_better, champion_value)
        logger.warning(
            "train_and_promote : %s refusé (%s) : %s. Aucune version, @%s inchangé.",
            result.preset, compared, reason, model_alias(),
        )
    return TrainResult(
        status=status,
        run_id=run.info.run_id,
        metric_name=result.metric_name,
        metric_value=float(result.metric_value),
        promotion_threshold=float(threshold),
        champion_metric_value=None if champion_value is None else float(champion_value),
        promoted=promoted,
        model_version=version,
        decision_threshold=float(result.decision_threshold),
    )


def _champion_label(champion: ChampionMetric | None) -> str:
    """Le champion comparé, pour les logs : « @champion version 1 à 0.6690 », par exemple."""
    if champion is None:
        return f"pas de @{model_alias()}"
    if champion.value is None:
        return f"@{model_alias()} version {champion.version}, modèle factice sans métrique"
    return f"@{model_alias()} version {champion.version} à {champion.value:.4f}"


def _rejection_reason(
    metric_value: float, threshold: float, greater_is_better: bool, champion_value: float | None
) -> str:
    """Cause d'un refus, pour les logs : le seuil, puis le champion, puis les variables du contrat."""
    if not should_promote(metric_value, threshold, greater_is_better):
        return "seuil de promotion non atteint"
    if not should_promote(metric_value, threshold, greater_is_better, champion_value):
        return "pas meilleur que le champion en place"
    return "variables différentes du contrat"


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
