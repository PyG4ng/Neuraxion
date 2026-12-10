#!/usr/bin/env bash
# Serveur MLflow de Docker Compose (tâche I1), avec la commande de C3
# (docs/conventions_mlflow.md, « Commande du serveur MLflow pour Compose ») :
# métadonnées dans le PostgreSQL du projet, artefacts servis par le serveur depuis le volume
# mlflow_artifacts.
set -euo pipefail

# L'adresse de la base passe par MLFLOW_BACKEND_STORE_URI, et non par --backend-store-uri :
# le mot de passe n'apparaît pas dans la liste des processus (ps). Elle est construite en
# Python pour encoder le mot de passe, qui peut ainsi contenir @, : ou / sans casser l'adresse.
MLFLOW_BACKEND_STORE_URI="$(python - <<'PYTHON'
import os
from urllib.parse import quote

env = os.environ
print(
    "postgresql+psycopg://{user}:{password}@{host}:{port}/{db}".format(
        user=quote(env["POSTGRES_USER"], safe=""),
        password=quote(env["POSTGRES_PASSWORD"], safe=""),
        host=env.get("POSTGRES_HOST") or "postgres",
        port=env.get("POSTGRES_PORT") or "5432",
        db=quote(env["POSTGRES_DB"], safe=""),
    )
)
PYTHON
)"
export MLFLOW_BACKEND_STORE_URI

# --allowed-hosts : le backend appelle http://mlflow:5000 ; localhost et 127.0.0.1 servent à
# ouvrir l'interface depuis la machine.
# --workers 1 : un seul processus suffit pour le projet (4 par défaut, autant de mémoire en plus).
exec mlflow server \
    --host 0.0.0.0 \
    --port 5000 \
    --workers 1 \
    --serve-artifacts \
    --artifacts-destination /mlartifacts \
    --allowed-hosts "mlflow:*,localhost:*,127.0.0.1:*"
