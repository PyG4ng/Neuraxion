"""Tests du découpage dans le temps (M1).

Ils vérifient que l'entraînement s'arrête avant 2015 : un prêt de la période de test fait
échouer le découpage au lieu d'entrer dans l'entraînement ou dans la validation.
"""

import pandas as pd
import pytest

from src.training import clean, temporal_split


def prets_dates(*dates) -> pd.DataFrame:
    """Un prêt nettoyé par date d'octroi, avec une cible qui alterne."""
    n = len(dates)
    return pd.DataFrame(
        {
            "issue_d": pd.to_datetime(list(dates)),
            "loan_amnt": [1_000.0 * (i + 1) for i in range(n)],
            "target": [i % 2 for i in range(n)],
        }
    )


def test_l_entrainement_s_arrete_avant_2015(cfg):
    prets = prets_dates(*pd.date_range("2007-06-01", "2014-12-01", freq="MS"))

    train, valid = temporal_split(prets, cfg)

    assert train["issue_d"].min() == pd.Timestamp("2007-06-01")
    assert train["issue_d"].max() == pd.Timestamp("2013-12-01")
    assert valid["issue_d"].min() == pd.Timestamp("2014-01-01")
    assert valid["issue_d"].max() == pd.Timestamp("2014-12-01")
    assert (pd.concat([train, valid])["issue_d"] < pd.Timestamp("2015-01-01")).all()
    assert len(train) + len(valid) == len(prets)


@pytest.mark.parametrize("date_de_test", ["2015-01-01", "2015-12-01"])
def test_un_pret_de_2015_fait_echouer_le_decoupage(cfg, date_de_test):
    prets = prets_dates("2013-06-01", "2014-06-01", date_de_test)

    with pytest.raises(ValueError, match="2015-01-01"):
        temporal_split(prets, cfg)


def test_un_pret_termine_de_2016_fait_echouer_le_decoupage(cfg, petit_contrat):
    # Son statut est terminé, donc clean() le garde : c'est temporal_split() qui l'arrête.
    prets = pd.DataFrame(
        {
            "loan_amnt": [10_000.0, 8_000.0, 5_000.0],
            "annual_inc": [55_000.0, 40_000.0, 70_000.0],
            "loan_status": ["Fully Paid", "Charged Off", "Fully Paid"],
            "issue_d": ["Jun-2013", "Jun-2014", "Mar-2016"],
            "funded_amnt": [10_000.0, 8_000.0, 5_000.0],
            "total_pymnt": [11_800.0, 2_000.0, 5_900.0],
        }
    )
    propres = clean(prets, cfg=cfg, contract=petit_contrat)
    assert len(propres) == 3

    with pytest.raises(ValueError, match="2015-01-01"):
        temporal_split(propres, cfg)


def test_les_bornes_sont_incluses_et_les_autres_prets_ecartes(cfg):
    prets = prets_dates("2007-05-01", "2007-06-01", "2013-12-31", "2014-01-01", "2014-12-31", None)

    train, valid = temporal_split(prets, cfg)

    assert train["issue_d"].tolist() == [pd.Timestamp("2007-06-01"), pd.Timestamp("2013-12-31")]
    assert valid["issue_d"].tolist() == [pd.Timestamp("2014-01-01"), pd.Timestamp("2014-12-31")]


def test_une_validation_vide_est_refusee(cfg):
    prets = prets_dates("2012-01-01", "2013-06-01")

    with pytest.raises(ValueError, match="validation"):
        temporal_split(prets, cfg)
