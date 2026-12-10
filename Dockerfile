# syntax=docker/dockerfile:1
# Image Python du projet (tâche I1), construite depuis la racine du dépôt.
#   prod     : backend (scripts/start_backend.sh) et serveur MLflow, sans outils de test ni Jupyter.
#   notebook : la même image, plus les groupes dev et notebooks, pour le service jupyter.
# L'interface a sa propre image : src/ui/Dockerfile.

FROM python:3.12-slim AS base
COPY --from=ghcr.io/astral-sh/uv:0.13.0 /uv /uvx /bin/
ENV PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH="/opt/venv/bin:$PATH"
# Les services tournent sous un utilisateur sans droits d'administration. Les dossiers montés
# en volumes nommés lui appartiennent : Docker recopie ces droits à la création du volume.
RUN useradd --create-home --uid 1000 neuraxion \
    && mkdir -p /app/data /mlartifacts \
    && chown neuraxion:neuraxion /app/data /mlartifacts
WORKDIR /app

FROM base AS prod
# Dépendances d'abord : cette couche reste en cache tant que uv.lock ne change pas.
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-default-groups --no-install-project
COPY . .
# Le projet s'installe en mode éditable : import src renvoie à /app/src.
# sed retire les fins de ligne Windows des scripts, que bash refuse.
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-default-groups \
    && sed -i 's/\r$//' scripts/*.sh
USER neuraxion
EXPOSE 8000
CMD ["bash", "scripts/start_backend.sh"]

FROM prod AS notebook
USER root
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen
USER neuraxion
EXPOSE 8888
# Le jeton vient de JUPYTER_TOKEN (.env.experiment). S'il est vide, Jupyter en tire un au hasard
# et l'affiche dans les logs : un jeton vide couperait toute authentification.
CMD ["bash", "-c", "[ -n \"${JUPYTER_TOKEN:-}\" ] || unset JUPYTER_TOKEN; exec jupyter lab --ip=0.0.0.0 --port=8888 --no-browser --ServerApp.root_dir=/app"]
