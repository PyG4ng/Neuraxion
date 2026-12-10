"""Tests du cleaning (M1), sur des prêts construits à la main.

Les deux premiers tests sont la vérification du §13 sur une règle de nettoyage importante :
la cible et les valeurs impossibles. Le contrat est toujours passé à clean() (fixture
petit_contrat), pour que ces tests ne dépendent pas de contracts/features.yaml.
"""

import datetime as dt
import logging

import pandas as pd
import pytest

from src.training import clean
from src.training.cleaning import to_dates


def pret(**changements) -> dict:
    """Un prêt brut valide, au format du fichier LendingClub. On ne change que ce que le test regarde."""
    base = {
        "loan_amnt": 10_000.0,
        "annual_inc": 55_000.0,
        "dti": 18.5,
        "fico_range_low": 700.0,
        "home_ownership": "RENT",
        "earliest_cr_line": "Aug-2003",
        "loan_status": "Fully Paid",
        "issue_d": "Dec-2013",
        "funded_amnt": 10_000.0,
        "total_pymnt": 11_800.0,
    }
    return {**base, **changements}


def test_la_cible_suit_le_statut_du_pret(cfg, petit_contrat):
    termines = {
        "Charged Off": 1,
        "Default": 1,
        "Does not meet the credit policy. Status:Charged Off": 1,
        "Fully Paid": 0,
        "Does not meet the credit policy. Status:Fully Paid": 0,
    }
    en_cours = ["Current", "In Grace Period", "Late (31-120 days)", None]
    prets = pd.DataFrame([pret(loan_status=statut) for statut in [*termines, *en_cours]])

    propres = clean(prets, cfg=cfg, contract=petit_contrat)

    # Les prêts en cours (ou sans statut) n'ont pas d'issue connue : ils sont écartés.
    assert propres["loan_status"].tolist() == list(termines)
    assert propres["target"].tolist() == list(termines.values())
    assert propres["target"].dtype == "int64"


def test_les_valeurs_impossibles_deviennent_manquantes(cfg, petit_contrat):
    prets = pd.DataFrame(
        [
            pret(annual_inc=0.0),
            pret(annual_inc=-1_000.0, loan_amnt=12_000.0),
            pret(dti=-1.0),
            pret(fico_range_low=200.0),
            pret(dti=0.0, loan_amnt=8_000.0),  # un dti nul est possible
        ]
    )

    propres = clean(prets, cfg=cfg, contract=petit_contrat)

    # Les lignes restent : seule la valeur impossible devient manquante.
    assert len(propres) == len(prets)
    assert propres["annual_inc"].isna().tolist() == [True, True, False, False, False]
    assert propres["dti"].isna().tolist() == [False, False, True, False, False]
    assert propres["fico_range_low"].isna().tolist() == [False, False, False, True, False]
    assert propres.iloc[4][["loan_amnt", "annual_inc", "dti"]].tolist() == [8_000.0, 55_000.0, 0.0]


def test_sans_loan_status_les_prets_sont_refuses(cfg, petit_contrat):
    # Sans le statut, une ancienne colonne target serait gardée sans aucun contrôle.
    prets = pd.DataFrame([pret(target=1), pret(target=7, loan_amnt=5_000.0)]).drop(columns="loan_status")

    with pytest.raises(ValueError, match="loan_status"):
        clean(prets, cfg=cfg, contract=petit_contrat)


def test_une_cible_recue_est_recalculee_a_partir_du_statut(cfg, petit_contrat):
    # La cible reçue contredit loan_status : clean() la remplace.
    prets = pd.DataFrame(
        [
            pret(loan_status="Charged Off", target=0),
            pret(loan_status="Fully Paid", target=1, loan_amnt=5_000.0),
        ]
    )

    propres = clean(prets, cfg=cfg, contract=petit_contrat)

    assert propres["target"].tolist() == [1, 0]


def test_un_entier_du_contrat_n_a_pas_de_partie_decimale(cfg, petit_contrat, caplog):
    contrat = {**petit_contrat, "features": [*petit_contrat["features"], {"name": "open_acc", "type": "integer"}]}
    prets = pd.DataFrame(
        [
            pret(open_acc=10.0),  # écrit 10.0, comme dans le fichier brut
            pret(open_acc=2.5, loan_amnt=5_000.0),
            pret(open_acc=None, loan_amnt=8_000.0),
        ]
    )

    with caplog.at_level(logging.WARNING, logger="src.training.cleaning"):
        propres = clean(prets, cfg=cfg, contract=contrat)

    # La fraction devient manquante, comme une valeur impossible : la ligne est gardée.
    assert len(propres) == 3
    assert propres["open_acc"].iloc[0] == 10
    assert propres["open_acc"].iloc[1:].isna().all()
    assert "1 valeurs non entières de open_acc" in caplog.text


def test_les_doublons_sont_retires(cfg, petit_contrat):
    prets = pd.DataFrame([pret(), pret(), pret(loan_amnt=5_000.0)])

    propres = clean(prets, cfg=cfg, contract=petit_contrat)

    assert sorted(propres["loan_amnt"]) == [5_000.0, 10_000.0]


def test_deux_prets_differents_a_la_reception_ne_sont_pas_des_doublons(cfg, petit_contrat):
    # Les deux revenus sont impossibles et deviennent manquants. Les lignes sont alors égales,
    # mais ce sont deux prêts différents à la réception : les deux restent.
    prets = pd.DataFrame([pret(annual_inc=0.0), pret(annual_inc=-1_000.0)])

    propres = clean(prets, cfg=cfg, contract=petit_contrat)

    assert len(propres) == 2
    assert propres["annual_inc"].isna().all()


def test_clean_n_ajoute_aucune_variable_d_entree(cfg, petit_contrat):
    # Les variables dérivées (les ratios de V2) sont calculées dans le pipeline, sinon elles
    # manqueraient à /predict. clean() n'ajoute que la cible et laisse les colonnes brutes.
    prets = pd.DataFrame([pret()])

    propres = clean(prets, cfg=cfg, contract=petit_contrat)

    assert set(propres.columns) == set(prets.columns) | {"target"}
    assert propres["earliest_cr_line"].tolist() == ["Aug-2003"]


def test_les_types_suivent_le_contrat(cfg, petit_contrat):
    prets = pd.DataFrame(
        [
            pret(dti="12.5", home_ownership="OWN"),
            pret(dti="illisible", home_ownership=None, loan_amnt=5_000.0),
        ]
    )

    propres = clean(prets, cfg=cfg, contract=petit_contrat)

    assert pd.api.types.is_numeric_dtype(propres["dti"])
    assert propres["dti"].iloc[0] == 12.5
    assert pd.isna(propres["dti"].iloc[1])
    assert pd.api.types.is_string_dtype(propres["home_ownership"])
    assert propres["home_ownership"].iloc[0] == "OWN"
    assert pd.isna(propres["home_ownership"].iloc[1])  # un manquant reste manquant
    assert propres["issue_d"].tolist() == [pd.Timestamp("2013-12-01")] * 2


def test_les_dates_sont_lues_quel_que_soit_leur_format():
    # Fichier brut, date ISO, objet date de PostgreSQL, puis deux valeurs illisibles.
    brutes = pd.Series(["Dec-2013", "2014-01-01", dt.date(2014, 2, 1), None, "illisible"], dtype=object)

    dates = to_dates(brutes)

    assert dates.iloc[:3].tolist() == [
        pd.Timestamp("2013-12-01"),
        pd.Timestamp("2014-01-01"),
        pd.Timestamp("2014-02-01"),
    ]
    assert dates.iloc[3:].isna().all()


def test_clean_ne_modifie_pas_le_dataframe_recu(cfg, petit_contrat):
    prets = pd.DataFrame([pret(annual_inc=0.0), pret(loan_status="Current"), pret(), pret()])
    copie = prets.copy()

    clean(prets, cfg=cfg, contract=petit_contrat)

    pd.testing.assert_frame_equal(prets, copie)
