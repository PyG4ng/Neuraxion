"""Runs de comparaison des notebooks, dans l'expérience credit-exploration.

Implémentation réelle : tâche R2. Conventions : docs/conventions_mlflow.md.
"""

import logging
from collections.abc import Mapping
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from ..training import PipelineResult

logger = logging.getLogger(__name__)


def log_comparison_run(
    result: "PipelineResult", tags: Mapping[str, str], *, log_model: bool = False
) -> str:
    """Enregistre un run de comparaison dans l'expérience credit-exploration.

    Comportement prévu (R2). Le run s'appelle <axe>-<variante>, par exemple pipeline-V2. Il
    reçoit les paramètres et les métriques de result, et tags tel quel.

    Paramètres
        result : résultat de run_pipeline().
        tags : dictionnaire renvoyé par comparison_tags(), passé tel quel.
        log_model : enregistre aussi le modèle, par exemple pour le run retenu par la synthèse.
            Faux par défaut : un modèle peut peser plusieurs dizaines de mégaoctets.

    Renvoie
        L'identifiant du run MLflow.

    Corps factice (C3) : lève NotImplementedError.
    """
    logger.warning("log_comparison_run : corps factice (C3), remplacé par R2. Aucun run enregistré.")
    raise NotImplementedError("log_comparison_run est livrée par la tâche R2 (src/registry/tracking.py).")
