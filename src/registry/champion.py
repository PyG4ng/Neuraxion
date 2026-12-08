"""Chargement du modèle @champion, servi par POST /predict.

Implémentation réelle : tâche R1. Conventions : docs/conventions_mlflow.md.
"""

import logging
from dataclasses import dataclass
from typing import Any

logger = logging.getLogger(__name__)


class InvalidChampionError(ValueError):
    """La version désignée par @champion ne peut pas être servie.

    load_champion() la lève si cette version n'a pas de seuil de décision valide, ou si son modèle
    ne donne pas ses variables d'entrée. L'API la traite comme un champion inservable : POST
    /predict répond 503, au lieu de servir une autre version que celle du registre.
    """


@dataclass(frozen=True)
class Champion:
    """Modèle servi, tel que le renvoie load_champion().

    C'est l'interface que contrôle src/api/served_model.py (A2).

    Attributs
        name : nom du modèle enregistré (MLFLOW_MODEL_NAME, credit-default par défaut).
        version : numéro de la version désignée par l'alias, en texte ("3"), jamais l'alias.
        model : pipeline scikit-learn chargé avec mlflow.sklearn.load_model. Il a
            predict_proba, et classes_ vaut [0, 1].
        decision_threshold : seuil de décision, lu dans le tag de version decision_threshold.
        features : variables d'entrée, dans l'ordre attendu par le modèle.
        contract_version : version du contrat de données de l'entraînement, lue dans le tag
            de version contract_version, ou None.
    """

    name: str
    version: str
    model: Any
    decision_threshold: float
    features: tuple[str, ...]
    contract_version: str | None


def load_champion() -> Champion | None:
    """Charge le modèle désigné par l'alias @champion.

    Comportement prévu (R1). Résout l'alias model_alias() du modèle model_name() sur le
    serveur de MLFLOW_TRACKING_URI, charge cette version avec mlflow.sklearn.load_model et lit
    ses tags decision_threshold et contract_version. L'API l'appelle à son démarrage et après
    chaque promotion, jamais pendant une requête.

    Renvoie
        Un Champion, ou None si le modèle enregistré ou l'alias n'existe pas encore.

    Lève
        InvalidChampionError si la version désignée ne peut pas être servie : l'API répond 503.
        L'exception de MLflow si le serveur ne répond pas : panne passagère, l'API garde le
        modèle qu'elle servait déjà.

    Corps factice (C3) : renvoie None, comme s'il n'y avait pas de champion.
    """
    logger.warning("load_champion : corps factice (C3), remplacé par R1. Aucun champion chargé.")
    return None
