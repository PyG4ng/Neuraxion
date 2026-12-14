"""MLflow du lot P3 : promotion, chargement du @champion et runs de comparaison.

Les noms et les règles sont décrits dans docs/conventions_mlflow.md, et les noms rassemblés
dans src.registry.conventions. Le premier entraînement au démarrage se lance avec
python -m src.registry.bootstrap : ce module n'est pas importé ici, pour que python -m le
charge une seule fois.
"""

from .champion import Champion, InvalidChampionError, UnreadableChampionMetricError, load_champion
from .promotion import TrainResult, should_promote, train_and_promote
from .tracking import log_comparison_result, log_comparison_run, start_comparison_run

__all__ = [
    "Champion",
    "InvalidChampionError",
    "TrainResult",
    "UnreadableChampionMetricError",
    "load_champion",
    "log_comparison_result",
    "log_comparison_run",
    "should_promote",
    "start_comparison_run",
    "train_and_promote",
]
