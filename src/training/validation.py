"""Étape 3 du pipeline : validation sur 2014 (tâche M2).

evaluate() calcule les sept métriques du protocole et choose_decision_threshold() choisit le
seuil de décision. La règle de décision est la même ici et dans /predict : un prêt est refusé
quand sa probabilité de défaut est supérieure ou égale au seuil, accepté sinon.
"""

import math
from collections.abc import Mapping
from typing import Any

import numpy as np
from numpy.typing import ArrayLike
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    precision_score,
    recall_score,
    roc_auc_score,
)

from .config import load_config

# Clés toujours présentes dans le résultat de evaluate().
METRIC_KEYS = (
    "roc_auc",
    "pr_auc",
    "brier",
    "precision",
    "recall",
    "acceptance_rate",
    "realized_profit",
)


def evaluate(
    y: ArrayLike,
    proba: ArrayLike,
    decision_threshold: float,
    profit: ArrayLike | None = None,
) -> dict[str, float]:
    """Calcule les métriques de validation d'un modèle.

    Un prêt est refusé quand sa probabilité de défaut est supérieure ou égale à
    decision_threshold, accepté sinon. /predict applique la même règle. La classe positive
    est le défaut (1) : precision et recall portent donc sur les prêts refusés.

    Une valeur par clé de METRIC_KEYS :
        roc_auc : ROC-AUC, la métrique de promotion ;
        pr_auc : aire sous la courbe précision-rappel (average precision) ;
        brier : score de Brier, plus il est bas, mieux c'est ;
        precision : part de vrais défauts parmi les prêts refusés, 0 si aucun prêt n'est refusé ;
        recall : part des défauts qui sont refusés ;
        acceptance_rate : part des prêts acceptés ;
        realized_profit : somme de profit sur les prêts acceptés, NaN si profit vaut None.

    Paramètres
        y : cible observée, 0 ou 1.
        proba : probabilité de défaut prédite, de même longueur que y.
        decision_threshold : seuil de décision, entre 0 et 1.
        profit : profit réalisé de chaque prêt s'il est accepté (total_pymnt - funded_amnt),
            ou None si ces colonnes manquent.

    Renvoie
        Un dictionnaire dont les clés sont exactement celles de METRIC_KEYS, avec des float.

    Lève
        ValueError si decision_threshold n'est pas un nombre fini entre 0 et 1, si les
        tableaux n'ont pas la même longueur, si y contient autre chose que 0 et 1, si une
        valeur manque, ou si y n'a qu'une classe (la ROC-AUC n'est alors pas définie).
    """
    decision_threshold = _as_threshold(decision_threshold)
    y, proba = _as_arrays(y, proba)
    if profit is not None:
        profit = _as_profit(profit, len(y))
    if np.unique(y).size < 2:
        raise ValueError("La cible n'a qu'une classe : la ROC-AUC et la PR-AUC ne sont pas définies.")
    reject = proba >= decision_threshold
    metrics = {
        "roc_auc": roc_auc_score(y, proba),
        "pr_auc": average_precision_score(y, proba),
        "brier": brier_score_loss(y, proba),
        "precision": precision_score(y, reject.astype(int), zero_division=0),
        "recall": recall_score(y, reject.astype(int), zero_division=0),
        "acceptance_rate": np.mean(~reject),
        "realized_profit": profit[~reject].sum() if profit is not None else np.nan,
    }
    return {key: float(metrics[key]) for key in METRIC_KEYS}


def choose_decision_threshold(
    y: ArrayLike,
    proba: ArrayLike,
    profit: ArrayLike,
    *,
    cfg: Mapping[str, Any] | None = None,
) -> float:
    """Choisit le seuil de décision sur la validation.

    Pour chaque seuil de la grille decision_threshold.grid (0,01 à 0,99 par pas de 0,01), on
    accepte les prêts dont la probabilité de défaut est inférieure au seuil et on additionne
    leur profit réalisé. On garde le seuil qui donne la plus grande somme, et le plus petit en
    cas d'égalité. y n'entre pas dans le calcul, car le profit contient déjà l'issue du prêt.
    Il sert seulement aux contrôles : même longueur que proba et profit, et rien d'autre que 0
    et 1. Une cible à une seule classe est donc acceptée.

    Paramètres
        y : cible observée sur la validation, 0 ou 1.
        proba : probabilité de défaut prédite sur la validation.
        profit : profit réalisé de chaque prêt s'il est accepté (total_pymnt - funded_amnt).
        cfg : protocole déjà chargé, pour la grille. Par défaut, load_config().

    Renvoie
        Le seuil de décision retenu, entre 0 et 1.

    Lève
        ValueError si profit vaut None (colonnes total_pymnt ou funded_amnt absentes), si les
        tableaux n'ont pas la même longueur, si y contient autre chose que 0 et 1, ou si une
        valeur manque.
    """
    if profit is None:
        raise ValueError(
            "Le seuil de décision se choisit sur le profit réalisé : il faut les colonnes "
            "total_pymnt et funded_amnt (section business du protocole)."
        )
    cfg = load_config() if cfg is None else cfg
    y, proba = _as_arrays(y, proba)
    profit = _as_profit(profit, len(y))
    grid = _threshold_grid(cfg)
    totals = np.array([profit[proba < threshold].sum() for threshold in grid])
    # argmax renvoie le premier maximum : le plus petit seuil en cas d'égalité.
    return float(grid[int(np.argmax(totals))])


def _threshold_grid(cfg: Mapping[str, Any]) -> np.ndarray:
    """Seuils essayés : de start à stop par pas de step, arrondis pour éviter 0.41000000000000003."""
    grid = cfg["decision_threshold"]["grid"]
    start, stop, step = float(grid["start"]), float(grid["stop"]), float(grid["step"])
    if not (0 < start <= stop < 1 and step > 0):
        raise ValueError(
            f"decision_threshold.grid invalide ({grid}) : il faut 0 < start <= stop < 1 et step > 0."
        )
    n = int(round((stop - start) / step)) + 1
    return np.round(start + step * np.arange(n), 10)


def _as_threshold(value: float) -> float:
    """Seuil de décision (float), après contrôle.

    Avec NaN, proba >= seuil est toujours faux : tous les prêts seraient acceptés sans erreur.
    """
    try:
        threshold = float(value)
    except (TypeError, ValueError):
        threshold = math.nan
    if not (math.isfinite(threshold) and 0 <= threshold <= 1):
        raise ValueError(f"decision_threshold doit être un nombre fini entre 0 et 1, pas {value!r}.")
    return threshold


def _as_arrays(y: ArrayLike, proba: ArrayLike) -> tuple[np.ndarray, np.ndarray]:
    """Cible (entiers 0 ou 1) et probabilités (float), après contrôle."""
    y = np.asarray(y, dtype=float)
    proba = np.asarray(proba, dtype=float)
    if y.ndim != 1 or proba.shape != y.shape:
        raise ValueError(
            f"y et proba doivent être deux tableaux de même longueur ({y.shape} et {proba.shape})."
        )
    if not np.isin(y, (0.0, 1.0)).all():
        raise ValueError("y ne doit contenir que 0 (remboursé) et 1 (défaut), sans valeur manquante.")
    if np.isnan(proba).any():
        raise ValueError("proba contient des valeurs manquantes.")
    return y.astype(int), proba


def _as_profit(profit: ArrayLike, n: int) -> np.ndarray:
    """Profit de chaque prêt (float), après contrôle de la longueur et des manquants."""
    profit = np.asarray(profit, dtype=float)
    if profit.shape != (n,):
        raise ValueError(f"profit doit avoir une valeur par prêt ({n}), pas la forme {profit.shape}.")
    if np.isnan(profit).any():
        raise ValueError(
            "profit contient des valeurs manquantes : total_pymnt ou funded_amnt manque pour "
            "certains prêts."
        )
    return profit
