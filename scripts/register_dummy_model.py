"""Enregistre un modèle factice sous @champion (tâche R1), en attendant le vrai entraînement (R2).

Le modèle est une régression logistique entraînée sur des prêts factices de C1
(make_synthetic_loans), avec les variables du contrat de données. Il est enregistré sous
credit-default (MLFLOW_MODEL_NAME), dans l'expérience credit-train. Sa version reçoit les tags
decision_threshold, contract_version et factice=oui, puis l'alias champion (MLFLOW_MODEL_ALIAS).
Les tags sont posés avant l'alias, pour que l'API ne trouve jamais un champion sans seuil.

Le script ne remplace pas un champion déjà présent. S'il y a déjà un @champion, il ne fait rien.
S'il en apparaît un pendant l'entraînement, la version factice est enregistrée mais ne reçoit pas
l'alias. L'alias est relu juste avant d'être posé : une promotion faite entre les deux serait
remplacée. On lance donc le script avant d'ouvrir POST /train.

Depuis la racine du dépôt, avec le MLflow local de docs/conventions_mlflow.md :

    uv run --env-file .env.experiment python scripts/register_dummy_model.py

Code de sortie : 0 si le modèle a un @champion à la fin, 1 si MLFLOW_TRACKING_URI manque.
"""

import logging
import os
import sys
from collections.abc import Mapping
from typing import Any

import mlflow
import numpy as np
import pandas as pd
from mlflow import MlflowClient
from mlflow.models import infer_signature
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline, make_pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from src.data.synthetic import make_synthetic_loans
from src.registry.champion import champion_version
from src.registry.conventions import (
    MODEL_ARTIFACT_PATH,
    TAG_DUMMY,
    TAG_YES,
    TRAIN_EXPERIMENT,
    VERSION_TAG_CONTRACT,
    VERSION_TAG_DECISION_THRESHOLD,
    model_alias,
    model_name,
)
from src.training import load_config, load_contract

logger = logging.getLogger("register_dummy_model")

N_LOANS = 20_000
# Seuil fixe : le modèle factice n'est pas validé sur 2014. Avec ce seuil, l'exemple prudent de
# contracts/examples.json est accepté et l'exemple risqué refusé.
DECISION_THRESHOLD = 0.5
RUN_NAME = "modele-factice"
# skops n'autorise pas d'office numpy.dtype, que gardent l'imputation et le one-hot.
SKOPS_TRUSTED_TYPES = ["numpy.dtype"]


def model_inputs(loans: pd.DataFrame, contract: Mapping[str, Any]) -> pd.DataFrame:
    """Les variables du contrat, typées comme l'API les passe au modèle.

    Variables catégorielles en object, les autres en float64, un manquant valant NaN : c'est ce
    que fait ServedChampion.frame() dans src/api/served_model.py (A2).
    """
    columns = {}
    for feature in contract["features"]:
        values = loans[feature["name"]]
        if feature["type"] == "categorical":
            columns[feature["name"]] = values.astype(object).where(values.notna(), np.nan)
        else:
            columns[feature["name"]] = values.astype("float64")
    return pd.DataFrame(columns)


def build_dummy_model(contract: Mapping[str, Any], cfg: Mapping[str, Any]) -> tuple[Pipeline, pd.DataFrame]:
    """Entraîne le modèle factice. Renvoie le modèle et les variables d'entraînement."""
    loans = make_synthetic_loans(N_LOANS, cfg["seed"], contract=contract)
    target = cfg["target"]
    labels = dict.fromkeys(target["negative"], 0) | dict.fromkeys(target["positive"], 1)
    y = loans[target["source"]].map(labels).astype("int64")
    inputs = model_inputs(loans, contract)

    numeric = [f["name"] for f in contract["features"] if f["type"] != "categorical"]
    categorical = [f["name"] for f in contract["features"] if f["type"] == "categorical"]
    preprocess = ColumnTransformer(
        [
            ("numeriques", make_pipeline(SimpleImputer(strategy="median"), StandardScaler()), numeric),
            (
                "categorielles",
                make_pipeline(SimpleImputer(strategy="most_frequent"), OneHotEncoder(handle_unknown="ignore")),
                categorical,
            ),
        ]
    )
    model = make_pipeline(preprocess, LogisticRegression(max_iter=1000)).fit(inputs, y)
    return model, inputs


def register(model: Pipeline, inputs: pd.DataFrame, contract: Mapping[str, Any], seed: int) -> str:
    """Enregistre le run et son modèle, puis crée la version avec ses tags, sans l'alias.

    La version n'est créée qu'une fois le run fermé : si la fermeture échoue, il ne reste pas de
    version sans tags. Renvoie le numéro de version.
    """
    example = inputs.head(5)
    mlflow.set_experiment(TRAIN_EXPERIMENT)
    with mlflow.start_run(run_name=RUN_NAME, tags={TAG_DUMMY: TAG_YES}):
        mlflow.log_params(
            {
                "model": "logistic_regression",
                "n_loans": len(inputs),
                "seed": seed,
                "decision_threshold": DECISION_THRESHOLD,
            }
        )
        info = mlflow.sklearn.log_model(
            model,
            name=MODEL_ARTIFACT_PATH,
            signature=infer_signature(example),
            input_example=example,
            # Liste donnée à la main : sinon MLflow la déduit du projet entier (uv export), ce qui est lent.
            pip_requirements=mlflow.sklearn.get_default_pip_requirements(include_skops=True),
            skops_trusted_types=SKOPS_TRUSTED_TYPES,
        )
    tags = {
        VERSION_TAG_DECISION_THRESHOLD: str(DECISION_THRESHOLD),
        VERSION_TAG_CONTRACT: str(contract["version"]),
        TAG_DUMMY: TAG_YES,
    }
    return str(mlflow.register_model(info.model_uri, model_name(), tags=tags).version)


def main() -> int:
    """Enregistre le modèle factice s'il n'y a pas encore de @champion. Renvoie le code de sortie."""
    if not os.environ.get("MLFLOW_TRACKING_URI"):
        logger.error("MLFLOW_TRACKING_URI absent : le script ne sait pas où enregistrer le modèle.")
        return 1
    name, alias = model_name(), model_alias()
    current = champion_version()
    if current is not None:
        logger.info("%s a déjà un @%s (version %s) : rien n'est enregistré.", name, alias, current)
        return 0

    contract, cfg = load_contract(), load_config()
    model, inputs = build_dummy_model(contract, cfg)
    version = register(model, inputs, contract, cfg["seed"])
    # L'entraînement a pris un moment : on relit l'alias juste avant de le poser, pour ne pas
    # remplacer un champion arrivé entre-temps.
    current = champion_version()
    if current is not None:
        logger.warning(
            "%s a reçu un @%s pendant l'entraînement (version %s) : il reste en place. "
            "La version factice %s est enregistrée, sans l'alias.",
            name,
            alias,
            current,
            version,
        )
        return 0
    MlflowClient().set_registered_model_alias(name, alias, version)
    logger.info(
        "Modèle factice enregistré : %s version %s sous @%s, seuil de décision %s.",
        name,
        version,
        alias,
        DECISION_THRESHOLD,
    )
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s : %(message)s")
    sys.exit(main())
