"""Premier entraînement au démarrage du backend : python -m src.registry.bootstrap (tâche R2).

scripts/start_backend.sh (I1) lance ce module après l'ingestion des données et la création du
schéma, juste avant uvicorn. Conventions : docs/conventions_mlflow.md.
"""

import logging
import os
import sys

from .champion import champion_version
from .conventions import model_alias
from .promotion import train_and_promote

logger = logging.getLogger(__name__)


def main() -> int:
    """Entraîne le préréglage default s'il n'y a pas encore de @champion.

    Si l'alias existe déjà, ne fait rien. Sinon, lance train_and_promote("default").

    Renvoie
        0 si un champion existait, ou si l'entraînement a eu lieu, même refusé : l'API démarre
        alors sans modèle, GET /health le signale et POST /predict répond 503.
        1 si MLFLOW_TRACKING_URI manque, si MLflow est injoignable ou si l'entraînement
        échoue : le script de démarrage s'arrête.
    """
    if not os.environ.get("MLFLOW_TRACKING_URI"):
        # Sans adresse, MLflow écrirait dans un mlflow.db du dossier courant.
        logger.error("bootstrap : MLFLOW_TRACKING_URI absent, le démarrage s'arrête.")
        return 1
    alias = model_alias()
    try:
        version = champion_version()
    except Exception as error:  # noqa: BLE001 - serveur absent ou en erreur : le démarrage s'arrête
        logger.error("bootstrap : impossible de lire @%s dans MLflow (%s : %s).", alias, type(error).__name__, error)
        return 1
    if version is not None:
        logger.info("bootstrap : @%s existe déjà (version %s), aucun entraînement.", alias, version)
        return 0

    logger.info("bootstrap : pas de @%s, premier entraînement avec le préréglage default.", alias)
    try:
        result = train_and_promote("default")
    except Exception:  # noqa: BLE001 - toute erreur d'entraînement arrête le démarrage
        logger.exception("bootstrap : l'entraînement a échoué.")
        return 1
    if result.promoted:
        logger.info("bootstrap : modèle promu, version %s sous @%s.", result.model_version, alias)
    else:
        logger.warning(
            "bootstrap : modèle refusé (%s %.4f, seuil %.4f). L'API démarre sans modèle : "
            "POST /predict répondra 503 jusqu'à la première promotion par POST /train.",
            result.metric_name,
            result.metric_value,
            result.promotion_threshold,
        )
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s : %(message)s")
    sys.exit(main())
