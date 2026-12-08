"""Enregistrement des runs dans MLflow (tâche R2).

start_comparison_run(), log_comparison_result() et log_comparison_run() enregistrent les runs de
comparaison des notebooks, dans l'expérience credit-exploration. Les autres fonctions servent
aussi à train_and_promote(), dans credit-train. Conventions : docs/conventions_mlflow.md.
"""

import logging
from collections.abc import Iterable, Iterator, Mapping
from contextlib import contextmanager
from typing import Any

import mlflow
import numpy as np
import pandas as pd
from mlflow import ActiveRun, MlflowClient
from mlflow.exceptions import MlflowException
from mlflow.models import infer_signature
from mlflow.models.model import ModelInfo
from mlflow.protos.databricks_pb2 import RESOURCE_ALREADY_EXISTS, ErrorCode
from mlflow.utils.mlflow_tags import MLFLOW_RUN_NOTE

from .. import training
from ..training import PipelineResult
from .conventions import EXPLORATION_EXPERIMENT, MODEL_ARTIFACT_PATH, comparison_run_name

logger = logging.getLogger(__name__)


@contextmanager
def start_comparison_run(tags: Mapping[str, str]) -> Iterator[ActiveRun]:
    """Ouvre un run de comparaison dans l'expérience credit-exploration, à utiliser avec with.

    Le run s'appelle <axe>-<variante>, par exemple pipeline-V2, et reçoit tags tel quel. On
    entraîne dans le bloc, puis on enregistre le résultat avec log_comparison_result(). Si une
    exception sort du bloc, MLflow ferme le run avec le statut FAILED, comme tout run ouvert par
    mlflow.start_run(), et le message de l'erreur devient la description du run. L'exception
    continue ensuite son chemin.

    Paramètres
        tags : dictionnaire renvoyé par comparison_tags(), passé tel quel.

    Renvoie
        Le run actif (mlflow.ActiveRun), le temps du bloc.

    Lève
        ValueError si tags n'a pas de valeur pour axe ou variante.
    """
    missing = [key for key in ("axe", "variante") if not tags.get(key)]
    if missing:
        raise ValueError(f"tags doit être le dictionnaire de comparison_tags() : il manque {', '.join(missing)}.")
    run_name = comparison_run_name(tags["axe"], tags["variante"])
    with mlflow.start_run(
        experiment_id=experiment_id(EXPLORATION_EXPERIMENT), run_name=run_name, tags=dict(tags)
    ) as run:
        try:
            yield run
        except Exception as error:
            # La description du run, celle de l'interface de MLflow : la synthèse y lit la cause.
            mlflow.set_tag(MLFLOW_RUN_NOTE, f"Échec : {type(error).__name__} : {error}")
            logger.warning("start_comparison_run : le run %s a échoué (%s).", run_name, type(error).__name__)
            raise
    logger.info("start_comparison_run : run %s enregistré dans %s.", run_name, EXPLORATION_EXPERIMENT)


def log_comparison_result(result: PipelineResult, *, log_model: bool = False) -> None:
    """Enregistre le résultat de run_pipeline() dans le run ouvert par start_comparison_run().

    Le run reçoit les paramètres et les métriques de result, plus duration_s, et le modèle si on
    le demande.

    Paramètres
        result : résultat de run_pipeline().
        log_model : enregistre aussi le modèle, par exemple pour le run retenu par la synthèse.
            Faux par défaut : un modèle peut peser plusieurs dizaines de mégaoctets.

    Lève
        RuntimeError s'il n'y a pas de run actif.
    """
    if mlflow.active_run() is None:
        raise RuntimeError(
            "Aucun run actif : log_comparison_result() s'appelle dans le bloc with start_comparison_run(tags)."
        )
    log_params_and_metrics(result)
    if log_model:
        log_sklearn_model(result.model, result.input_example, skops_trusted_types=pipeline_trusted_types())


def log_comparison_run(result: PipelineResult, tags: Mapping[str, str], *, log_model: bool = False) -> str:
    """Enregistre un run de comparaison dont le résultat est déjà calculé.

    Raccourci de start_comparison_run(tags) suivi de log_comparison_result(result,
    log_model=log_model). Une variante entraînée hors du bloc n'a pas de run si elle échoue :
    pour garder son run, marqué FAILED, on entraîne dans le bloc de start_comparison_run().

    Paramètres
        result : résultat de run_pipeline().
        tags : dictionnaire renvoyé par comparison_tags(), passé tel quel.
        log_model : comme pour log_comparison_result().

    Renvoie
        L'identifiant du run MLflow.

    Lève
        ValueError si tags n'a pas de valeur pour axe ou variante.
    """
    with start_comparison_run(tags) as run:
        log_comparison_result(result, log_model=log_model)
    return run.info.run_id


def log_params_and_metrics(result: PipelineResult) -> None:
    """Paramètres et métriques de result dans le run actif, plus la durée (duration_s)."""
    mlflow.log_params(result.params)
    mlflow.log_metrics({**result.metrics, "duration_s": result.duration_s})


def log_sklearn_model(model: Any, input_example: pd.DataFrame, *, skops_trusted_types: Iterable[str] = ()) -> ModelInfo:
    """Enregistre un modèle scikit-learn dans le run actif, sous le nom model, sans créer de version.

    La signature et l'exemple viennent de input_example, typé comme l'API passe les demandes
    au modèle (serving_example). ModelInfo.model_uri désigne le modèle, pour en faire une version.
    """
    example = serving_example(input_example)
    return mlflow.sklearn.log_model(
        model,
        name=MODEL_ARTIFACT_PATH,
        signature=infer_signature(example),
        input_example=example,
        # Liste donnée à la main : sinon MLflow la déduit de tout le projet (uv export), ce qui est lent.
        pip_requirements=mlflow.sklearn.get_default_pip_requirements(include_skops=True),
        skops_trusted_types=list(skops_trusted_types),
    )


def pipeline_trusted_types() -> tuple[str, ...]:
    """Types que skops doit accepter pour un pipeline de src.training.

    La liste SKOPS_TRUSTED_TYPES vient de M2 (#55). Le corps factice de C2 n'en a pas besoin.
    """
    return tuple(getattr(training, "SKOPS_TRUSTED_TYPES", ()))


def serving_example(example: pd.DataFrame) -> pd.DataFrame:
    """Exemple d'entrée typé comme l'API passe une demande au modèle.

    Nombres en float64, le reste en object, un manquant valant NaN : c'est ce que fait
    ServedChampion.frame() dans src/api/served_model.py (A2). Un entier y devient donc un
    float64, ce qui évite à la signature MLflow des colonnes d'entiers qui ne peuvent pas être
    manquants.
    """
    columns = {}
    for name, values in example.items():
        if pd.api.types.is_numeric_dtype(values) and not pd.api.types.is_bool_dtype(values):
            columns[name] = values.astype("float64")
        else:
            columns[name] = values.astype(object).where(values.notna(), np.nan)
    return pd.DataFrame(columns, index=example.index)


def experiment_id(name: str) -> str:
    """Identifiant de l'expérience name, créée si besoin.

    N'appelle pas mlflow.set_experiment : l'expérience active d'un notebook ne change pas.
    """
    client = MlflowClient()
    experiment = client.get_experiment_by_name(name)
    if experiment is not None:
        return experiment.experiment_id
    try:
        return client.create_experiment(name)
    except MlflowException as error:
        # Créée entre-temps, par exemple par un autre entraînement lancé au même moment.
        if error.error_code != ErrorCode.Name(RESOURCE_ALREADY_EXISTS):
            raise
        return client.get_experiment_by_name(name).experiment_id
