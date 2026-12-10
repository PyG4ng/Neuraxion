#!/usr/bin/env bash
# Démarrage du backend dans Docker Compose (tâche I1). Quatre étapes, dans l'ordre :
#   1. ingestion des données              python -m src.data.ingest         (tâche D1)
#   2. création du schéma de la base      python -m src.db.init_db          (tâche A2)
#   3. premier entraînement, seulement s'il n'existe pas encore de @champion
#                                         python -m src.registry.bootstrap  (tâche R2)
#   4. API, en un seul processus          uvicorn src.api.main:app          (tâche A1)
# Toutes les étapes sont obligatoires. Si l'une échoue, y compris parce que son module ne
# s'importe pas, le script la nomme et s'arrête : le conteneur s'arrête avec lui.
set -uo pipefail

log() {
    printf '[démarrage] %s\n' "$*"
}

fail() {
    log "$1 : le backend s'arrête. Corrigez l'erreur affichée ci-dessus, puis relancez docker compose up." >&2
    exit "$2"
}

# Si Kaggle refuse le téléchargement, les messages de D1 (src/data/download.py) demandent de
# déposer le fichier dans data/raw/. Compose monte ce dossier du dépôt en lecture seule sur
# /mnt/data/raw : le fichier déposé est recopié dans le volume des données, où l'ingestion le
# trouve. Un fichier complet déjà présent dans le volume est gardé.
copy_deposited_file() {
    python - <<'PYTHON'
import shutil
import sys
from pathlib import Path

from src.data.download import EXPECTED_SIZE, FILENAME

deposited = Path("/mnt/data/raw") / FILENAME
target = Path("/app/data/raw") / FILENAME
complete = target.is_file() and target.stat().st_size == EXPECTED_SIZE
if deposited.is_file() and not complete:
    print(f"[démarrage] Fichier déposé dans data/raw/ : copie de {FILENAME} dans le volume des données.")
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(f"{FILENAME}.copie")
    try:
        shutil.copyfile(deposited, partial)
        copied_size = partial.stat().st_size
        if copied_size == EXPECTED_SIZE:
            partial.replace(target)
        else:
            print(
                f"[démarrage] Fichier déposé ignoré : {copied_size} octets copiés, "
                f"{EXPECTED_SIZE} attendus. L'ingestion poursuit son démarrage normal.",
                file=sys.stderr,
            )
    finally:
        partial.unlink(missing_ok=True)
PYTHON
}

run_step() {
    local label="$1" module="$2"
    log "Étape « $label » : python -m $module"
    local start=$SECONDS
    python -m "$module"
    local code=$?
    [ "$code" -eq 0 ] || fail "Échec de l'étape « $label » (code $code)" "$code"
    log "Étape « $label » terminée en $((SECONDS - start)) s."
}

copy_deposited_file || fail "Échec de la copie du fichier déposé dans data/raw/" 1
run_step "ingestion des données" src.data.ingest
run_step "création du schéma" src.db.init_db
run_step "premier entraînement" src.registry.bootstrap

log "Lancement de l'API sur le port 8000."
# --workers 1 : un seul processus, même si WEB_CONCURRENCY est défini. Le modèle chargé et le
# verrou de POST /train valent pour un processus (docs/api.md).
# --no-access-log : le journal d'accès d'uvicorn contient l'adresse IP des clients.
exec uvicorn src.api.main:app --host 0.0.0.0 --port 8000 --workers 1 --no-access-log
