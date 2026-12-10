#!/usr/bin/env bash
# Remise à zéro de l'application Docker Compose (tâche I2, README section « Remise à zéro »).
# Supprime les conteneurs et les volumes du projet, puis relance l'application comme au premier
# démarrage : schéma de la base, données et premier entraînement sont recréés.
#
#   bash scripts/reset.sh                    supprime aussi les données téléchargées
#   bash scripts/reset.sh --garder-donnees   garde le volume data : pas de nouveau téléchargement
#
# Volumes supprimés, avec tout leur contenu :
#   postgres_data      PostgreSQL : inférences, table d'entraînement, runs et versions de MLflow
#   mlflow_artifacts   fichiers des modèles enregistrés par MLflow
#   data               fichier Kaggle téléchargé et données préparées (gardé avec --garder-donnees)
# Le dépôt, .env.production et le dossier data/raw/ du dépôt ne sont pas touchés.
# Le script demande de taper « oui » avant de supprimer quoi que ce soit.
set -euo pipefail

cd "$(dirname "$0")/.."

garder_donnees=false
if [ "$#" -gt 1 ]; then
    echo "Une seule option possible. Usage : bash scripts/reset.sh [--garder-donnees]" >&2
    exit 2
fi
case "${1:-}" in
    "") ;;
    --garder-donnees) garder_donnees=true ;;
    *)
        echo "Option inconnue : $1. Usage : bash scripts/reset.sh [--garder-donnees]" >&2
        exit 2
        ;;
esac

# Nom du projet Compose (name: dans docker-compose.yml, ou COMPOSE_PROJECT_NAME s'il est défini).
if ! configuration="$(docker compose config)"; then
    echo "Configuration Docker Compose illisible : Docker est-il lancé, et .env.production existe-t-il" >&2
    echo "(README, section « Configuration ») ? Rien n'a été supprimé." >&2
    exit 1
fi
projet="$(printf '%s\n' "$configuration" | sed -n 's/^name: //p' | head -n 1)"
if [ -z "$projet" ]; then
    echo "Nom du projet Docker Compose introuvable. Rien n'a été supprimé." >&2
    exit 1
fi

volumes="postgres_data mlflow_artifacts"
if [ "$garder_donnees" = false ]; then
    volumes="$volumes data"
fi

echo "ATTENTION : remise à zéro du projet Docker Compose « $projet »."
echo "Ces volumes vont être supprimés, avec tout leur contenu :"
for volume in $volumes; do
    echo "  - ${projet}_${volume}"
done
echo "Toutes les inférences enregistrées et tous les modèles de MLflow (runs, versions, @champion)"
echo "seront perdus, sans retour possible."
if [ "$garder_donnees" = false ]; then
    echo "Les données seront aussi téléchargées et préparées à nouveau au prochain démarrage."
fi
read -r -p "Tapez « oui » pour continuer : " reponse || reponse=""
if [ "$reponse" != "oui" ]; then
    echo "Remise à zéro annulée : rien n'a été supprimé."
    exit 1
fi

# --profile experiment : arrête aussi Jupyter, qui utilise le volume data.
docker compose --profile experiment down --remove-orphans
for volume in $volumes; do
    if docker volume inspect "${projet}_${volume}" > /dev/null 2>&1; then
        docker volume rm "${projet}_${volume}" > /dev/null
        echo "Volume supprimé : ${projet}_${volume}"
    fi
done

echo "Relance de l'application. Le premier démarrage prend plusieurs minutes (README, section"
echo "« Lancement avec Docker Compose ») ; pour le suivre, dans un autre terminal : docker compose logs -f backend"
docker compose up --build -d --wait
# Adresses lues dans Compose : elles restent justes si un port a été changé dans .env.
echo "Application prête :"
echo "  interface  http://$(docker compose port ui 4173)"
echo "  API        http://$(docker compose port backend 8000)/docs"
echo "  MLflow     http://$(docker compose port mlflow 5000)"
