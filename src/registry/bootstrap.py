"""Premier entraînement au démarrage du backend : python -m src.registry.bootstrap.

scripts/start_backend.sh (I1) lance ce module après l'ingestion des données et la création du
schéma, juste avant uvicorn. Implémentation réelle : tâche R2.
Conventions : docs/conventions_mlflow.md.
"""

import logging
import sys

logger = logging.getLogger(__name__)


def main() -> int:
    """Entraîne le préréglage default s'il n'y a pas encore de @champion.

    Comportement prévu (R2). Si l'alias existe déjà, ne fait rien. Sinon, lance
    train_and_promote("default").

    Renvoie
        0 si un champion existait, ou si l'entraînement a eu lieu, même refusé : l'API démarre
        alors sans modèle, GET /health le signale et POST /predict répond 503.
        1 si MLflow est injoignable ou si l'entraînement échoue : le script de démarrage
        s'arrête.

    Corps factice (C3) : n'entraîne rien et renvoie 0, pour que la suite du démarrage puisse
    être testée.
    """
    logger.warning("bootstrap : corps factice (C3), remplacé par R2. Aucun entraînement lancé.")
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s : %(message)s")
    sys.exit(main())
