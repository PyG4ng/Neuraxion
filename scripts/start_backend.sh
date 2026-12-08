#!/usr/bin/env bash
# Démarrage du backend dans Docker Compose (tâche I1). Quatre étapes, dans l'ordre :
#   1. ingestion des données              python -m src.data.ingest         (tâche D1)
#   2. création du schéma de la base      python -m src.db.init_db          (tâche A2)
#   3. premier entraînement, seulement s'il n'existe pas encore de @champion
#                                         python -m src.registry.bootstrap  (tâche R2)
#   4. API, en un seul processus          uvicorn src.api.main:app          (tâche A1)
# Si une étape échoue, le script nomme l'étape et s'arrête : le conteneur s'arrête avec lui.
# Une étape dont le module n'existe pas encore est sautée, avec un avertissement : Compose
# démarre ainsi avec les bouchons, avant que toutes les tâches soient livrées. L'API, elle,
# est indispensable.
set -uo pipefail

log() {
    printf '[démarrage] %s\n' "$*"
}

module_exists() {
    python -c 'import importlib.util, sys; sys.exit(0 if importlib.util.find_spec(sys.argv[1]) else 1)' "$1" 2>/dev/null
}

run_step() {
    local label="$1" module="$2" task="$3"
    if ! module_exists "$module"; then
        log "Étape « $label » sautée : $module n'existe pas encore (tâche $task)."
        return 0
    fi
    log "Étape « $label » : python -m $module"
    local start=$SECONDS
    python -m "$module"
    local code=$?
    if [ "$code" -ne 0 ]; then
        log "Échec de l'étape « $label » (code $code) : le backend s'arrête. Corrigez l'erreur affichée ci-dessus, puis relancez docker compose up." >&2
        exit "$code"
    fi
    log "Étape « $label » terminée en $((SECONDS - start)) s."
}

run_step "ingestion des données" src.data.ingest D1
run_step "création du schéma" src.db.init_db A2
run_step "premier entraînement" src.registry.bootstrap R2

if ! module_exists src.api.main; then
    log "Démarrage impossible : src.api.main n'existe pas encore (tâche A1)." >&2
    exit 1
fi
log "Lancement de l'API sur le port 8000."
# Un seul processus (pas de --workers) : le verrou de POST /train vaut pour un processus (docs/api.md).
# --no-access-log : le journal d'accès d'uvicorn contient l'adresse IP des clients.
exec uvicorn src.api.main:app --host 0.0.0.0 --port 8000 --no-access-log
