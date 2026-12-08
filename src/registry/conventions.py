"""Noms MLflow du projet, décrits dans docs/conventions_mlflow.md.

Le nom du modèle et son alias se lisent dans l'environnement (MLFLOW_MODEL_NAME,
MLFLOW_MODEL_ALIAS), avec la valeur de .env.example si la variable manque. Les autres noms
n'ont pas de variable : ils sont fixés ici. tests/registry/test_conventions.py vérifie que ce
module, .env.example et le document concordent.
"""

import os

# Variables d'environnement de .env.example, et leur valeur dans ce fichier.
MODEL_NAME_ENV = "MLFLOW_MODEL_NAME"
MODEL_ALIAS_ENV = "MLFLOW_MODEL_ALIAS"
DEFAULT_MODEL_NAME = "credit-default"
DEFAULT_MODEL_ALIAS = "champion"

# Expériences : POST /train et le premier entraînement (Compose), les notebooks (local).
TRAIN_EXPERIMENT = "credit-train"
EXPLORATION_EXPERIMENT = "credit-exploration"

# Tags des runs. axe, variante, lot et protocole des runs de comparaison viennent de
# comparison_tags() (src.training).
TAG_DECISION = "decision"
TAG_PROTOCOL = "protocole"
DECISION_PROMOTED = "promoted"
DECISION_REJECTED = "rejected"
TAG_FINAL_CHOICE = "choix_final"
TAG_DUMMY = "factice"
TAG_YES = "oui"

# Tags des versions du modèle enregistré.
VERSION_TAG_DECISION_THRESHOLD = "decision_threshold"
VERSION_TAG_ROC_AUC = "roc_auc_val"
VERSION_TAG_CONTRACT = "contract_version"

# Nom du modèle d'un run (MLflow 3 le range à part, hors des artefacts du run), puis dossiers
# des artefacts d'un run d'entraînement.
MODEL_ARTIFACT_PATH = "model"
CONTRACT_ARTIFACT_PATH = "contract"
CONFIG_ARTIFACT_PATH = "config"


def model_name() -> str:
    """Nom du modèle enregistré : MLFLOW_MODEL_NAME, sinon credit-default."""
    return os.environ.get(MODEL_NAME_ENV) or DEFAULT_MODEL_NAME


def model_alias() -> str:
    """Alias du modèle servi par POST /predict : MLFLOW_MODEL_ALIAS, sinon champion."""
    return os.environ.get(MODEL_ALIAS_ENV) or DEFAULT_MODEL_ALIAS


def train_run_name(preset: str) -> str:
    """Nom du run d'un entraînement de credit-train, par exemple train-default."""
    return f"train-{preset}"


def comparison_run_name(axe: str, variante: str) -> str:
    """Nom du run d'une comparaison de credit-exploration, par exemple pipeline-V2."""
    return f"{axe}-{variante}"
