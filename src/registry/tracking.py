"""Runs de comparaison des notebooks, dans l'expérience credit-exploration.

Implémentation réelle : tâche R2. Conventions : docs/conventions_mlflow.md.
"""

import logging
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from mlflow import ActiveRun

    from ..training import PipelineResult

logger = logging.getLogger(__name__)


@contextmanager
def start_comparison_run(tags: Mapping[str, str]) -> Iterator["ActiveRun"]:
    """Ouvre un run de comparaison dans l'expérience credit-exploration, à utiliser avec with.

    Comportement prévu (R2). Le run s'appelle <axe>-<variante>, par exemple pipeline-V2, et
    reçoit tags tel quel. On entraîne dans le bloc, puis on enregistre le résultat avec
    log_comparison_result(). Si une exception sort du bloc, MLflow ferme le run avec le statut
    FAILED, comme tout run ouvert par mlflow.start_run(), et le message de l'erreur devient la
    description du run. L'exception continue ensuite son chemin.

    Paramètres
        tags : dictionnaire renvoyé par comparison_tags(), passé tel quel.

    Renvoie
        Le run actif (mlflow.ActiveRun), le temps du bloc.

    Lève
        ValueError si tags n'a pas de valeur pour axe ou variante.

    Corps factice (C3) : lève NotImplementedError.
    """
    logger.warning("start_comparison_run : corps factice (C3), remplacé par R2. Aucun run ouvert.")
    raise NotImplementedError("start_comparison_run est livrée par la tâche R2 (src/registry/tracking.py).")
    yield  # rend la fonction génératrice, comme le vrai corps


def log_comparison_result(result: "PipelineResult", *, log_model: bool = False) -> None:
    """Enregistre le résultat de run_pipeline() dans le run ouvert par start_comparison_run().

    Comportement prévu (R2). Le run reçoit les paramètres et les métriques de result, plus
    duration_s, et le modèle si on le demande.

    Paramètres
        result : résultat de run_pipeline().
        log_model : enregistre aussi le modèle, par exemple pour le run retenu par la synthèse.
            Faux par défaut : un modèle peut peser plusieurs dizaines de mégaoctets.

    Lève
        RuntimeError s'il n'y a pas de run actif.

    Corps factice (C3) : lève NotImplementedError.
    """
    logger.warning("log_comparison_result : corps factice (C3), remplacé par R2. Rien n'est enregistré.")
    raise NotImplementedError("log_comparison_result est livrée par la tâche R2 (src/registry/tracking.py).")


def log_comparison_run(
    result: "PipelineResult", tags: Mapping[str, str], *, log_model: bool = False
) -> str:
    """Enregistre un run de comparaison dont le résultat est déjà calculé.

    Comportement prévu (R2). Raccourci de start_comparison_run(tags) suivi de
    log_comparison_result(result, log_model=log_model). Une variante entraînée hors du bloc
    n'a pas de run si elle échoue : pour garder son run, marqué FAILED, on entraîne dans le
    bloc de start_comparison_run().

    Paramètres
        result : résultat de run_pipeline().
        tags : dictionnaire renvoyé par comparison_tags(), passé tel quel.
        log_model : comme pour log_comparison_result().

    Renvoie
        L'identifiant du run MLflow.

    Lève
        ValueError si tags n'a pas de valeur pour axe ou variante.

    Corps factice (C3) : lève NotImplementedError.
    """
    logger.warning("log_comparison_run : corps factice (C3), remplacé par R2. Aucun run enregistré.")
    raise NotImplementedError("log_comparison_run est livrée par la tâche R2 (src/registry/tracking.py).")
