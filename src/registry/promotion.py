"""Décision de promotion et entraînement déclenché par POST /train.

should_promote() est réelle dès C3. train_and_promote() : tâche R2.
Conventions : docs/conventions_mlflow.md.
"""

import logging
import math
import numbers
from dataclasses import dataclass
from typing import Literal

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

    Comportement prévu (R2). run_pipeline(preset=preset) lit la table d'entraînement. Le run
    train-<preset> reçoit les paramètres, les métriques, le modèle avec sa signature, le contrat
    et le protocole. should_promote() compare la métrique au seuil du protocole. Promu : une
    fois le run fermé, une version est créée avec ses tags, puis l'alias @champion passe sur
    elle. Refusé : le run est marqué decision=rejected, l'alias ne bouge pas et un
    avertissement est écrit dans les logs.

    Paramètres
        preset : préréglage de POST /train (default, rapide ou faible).

    Renvoie
        Un TrainResult.

    Corps factice (C3) : lève NotImplementedError.
    """
    logger.warning("train_and_promote : corps factice (C3), remplacé par R2. Aucun entraînement.")
    raise NotImplementedError("train_and_promote est livrée par la tâche R2 (src/registry/promotion.py).")
