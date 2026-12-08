"""Découpage dans le temps défini par le protocole (tâche M1)."""

import logging
from collections.abc import Mapping
from typing import Any, NamedTuple

import pandas as pd

from .cleaning import to_dates
from .config import load_config

logger = logging.getLogger(__name__)


class Split(NamedTuple):
    """Entraînement et validation. Le test (2015) n'en fait jamais partie."""

    train: pd.DataFrame
    valid: pd.DataFrame


def temporal_split(df: pd.DataFrame, cfg: Mapping[str, Any] | None = None) -> Split:
    """Sépare les prêts nettoyés en entraînement et validation selon la date d'octroi.

    L'entraînement garde les prêts dont issue_d est entre split.train.start et
    split.train.end (juin 2007 à décembre 2013), la validation ceux de split.valid (2014),
    bornes incluses. Si un prêt est daté de split.test.start (1er janvier 2015) ou après, la
    fonction lève ValueError : le test ne doit entrer ni dans l'entraînement ni dans la
    validation. Les prêts qui ne tombent dans aucune des deux périodes (avant juin 2007, ou
    sans date) sont écartés, avec un avertissement dans les logs.

    Paramètres
        df : prêts nettoyés par clean().
        cfg : protocole déjà chargé. Par défaut, load_config().

    Renvoie
        Split(train, valid), deux nouveaux DataFrame. On peut écrire train, valid = temporal_split(df, cfg).

    Lève
        ValueError si la colonne de date manque, si un prêt est daté de la période de test ou
        après, ou si l'entraînement ou la validation est vide.
    """
    cfg = load_config() if cfg is None else cfg
    split = cfg["split"]
    column = split["date_column"]
    if column not in df.columns:
        raise ValueError(f"Colonne {column} absente : impossible de découper les prêts dans le temps.")
    dates = to_dates(df[column])

    test_start = pd.Timestamp(split["test"]["start"])
    n_test = int((dates >= test_start).sum())
    if n_test:
        raise ValueError(
            f"{n_test} prêt(s) daté(s) du {test_start:%Y-%m-%d} ou après. La période de test ne "
            "doit entrer ni dans l'entraînement ni dans la validation (section split.test du protocole)."
        )

    in_train = _in_period(dates, split["train"])
    in_valid = _in_period(dates, split["valid"])
    n_outside = int((~(in_train | in_valid)).sum())
    if n_outside:
        logger.warning(
            "temporal_split : %d prêts sans date ou hors des périodes d'entraînement et de "
            "validation sont écartés.",
            n_outside,
        )

    train = df.loc[in_train.to_numpy()].copy()
    valid = df.loc[in_valid.to_numpy()].copy()
    for name, part in (("l'entraînement", train), ("la validation", valid)):
        if part.empty:
            raise ValueError(
                f"Aucun prêt pour {name} : vérifiez les dates de {column} (section split du protocole)."
            )
    return Split(train=train, valid=valid)


def _in_period(dates: pd.Series, period: Mapping[str, Any]) -> pd.Series:
    """True pour les dates de la période, bornes incluses et comparées au jour près."""
    start = pd.Timestamp(period["start"])
    end = pd.Timestamp(period["end"]) + pd.Timedelta(days=1)
    return (dates >= start) & (dates < end)
