"""Décision de promotion et entraînement déclenché par POST /train.

should_promote() : C3. train_and_promote() : tâche R2. Conventions : docs/conventions_mlflow.md.
"""

import logging
import math
import numbers
from dataclasses import dataclass
from typing import Literal

import mlflow
from mlflow import MlflowClient

from ..training import PipelineResult, load_config, run_pipeline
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
from .tracking import experiment_id, log_params_and_metrics, log_sklearn_model, pipeline_trusted_types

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
    """Entraîne un préréglage, enregistre le run dans credit-train, puis promeut ou refuse.

    run_pipeline(preset=preset) lit la table d'entraînement. should_promote() compare la
    métrique de validation au seuil du protocole. Le run train-<preset> reçoit les paramètres,
    les métriques, le modèle avec sa signature, le contrat, le protocole et les tags decision et
    protocole.

    Promu : une fois le run fermé, son modèle devient une version de model_name(), créée avec
    ses tags (decision_threshold, roc_auc_val, contract_version), puis l'alias @champion passe
    sur elle. L'API ne trouve donc jamais un champion sans seuil, et un run qui n'a pas pu être
    fermé ne laisse pas de version. Refusé : aucune version n'est créée, l'alias ne bouge pas,
    et un avertissement est écrit dans les logs.

    Paramètres
        preset : préréglage de POST /train (default, rapide ou faible).

    Renvoie
        Un TrainResult, que POST /train renvoie tel quel.

    Lève
        L'exception de run_pipeline() si l'entraînement échoue, celle de MLflow si le serveur
        ne répond pas. L'alias ne bouge pas.
    """
    cfg = load_config()
    promotion = cfg["promotion"]
    result = run_pipeline(preset=preset, cfg=cfg)
    promoted = should_promote(result.metric_value, promotion["threshold"], promotion["greater_is_better"])
    status = DECISION_PROMOTED if promoted else DECISION_REJECTED

    with mlflow.start_run(
        experiment_id=experiment_id(TRAIN_EXPERIMENT),
        run_name=train_run_name(result.preset),
        tags={TAG_DECISION: status, TAG_PROTOCOL: str(cfg["protocol_version"])},
    ) as run:
        log_params_and_metrics(result)
        mlflow.log_artifact(str(CONTRACT_PATH), artifact_path=CONTRACT_ARTIFACT_PATH)
        mlflow.log_artifact(str(CONFIG_PATH), artifact_path=CONFIG_ARTIFACT_PATH)
        model_info = log_sklearn_model(
            result.model, result.input_example, skops_trusted_types=pipeline_trusted_types()
        )

    version = None
    if promoted:
        version = _promote(model_info.model_uri, result)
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
