"""Tests directs des parties de pipeline.py déjà réelles depuis C2.

Tirage de l'entraînement, choix des colonnes d'entrée, profit et probabilité de défaut :
ces règles ne changent pas quand M2 remplace les corps factices.
"""

import pandas as pd
import pytest
from sklearn.dummy import DummyClassifier
from sklearn.pipeline import Pipeline

from src.training import build_pipeline, resolve_preset, run_pipeline
from src.training.pipeline import _default_probability, _profit


def test_le_tirage_ne_touche_que_l_entrainement(cfg, petits_prets, petit_contrat):
    complet = run_pipeline(petits_prets, {}, cfg=cfg, contract=petit_contrat)
    tire = run_pipeline(petits_prets, {"sample_size": 10}, cfg=cfg, contract=petit_contrat)

    assert complet.n_train > 10
    assert tire.n_train == tire.params["n_train"] == 10
    assert tire.n_valid == complet.n_valid


@pytest.mark.parametrize(
    "interdite",
    ["target", "loan_status", "issue_d", "funded_amnt", "total_pymnt", "grade", "sub_grade",
     "int_rate", "installment", "funded_amnt_inv"],
)
def test_une_colonne_reservee_n_entre_jamais_dans_le_modele(
    cfg, petits_prets, petit_contrat, interdite
):
    prets = petits_prets.assign(
        grade="B", sub_grade="B2", int_rate=12.5, installment=350.0, funded_amnt_inv=10_000.0
    )
    contrat = {
        **petit_contrat,
        "features": [*petit_contrat["features"], {"name": interdite, "type": "numeric"}],
    }
    # Le message exact est vérifié : une autre erreur qui citerait la colonne (par exemple
    # celle de temporal_split sur issue_d) ne doit pas faire passer le test.
    message = f"interdites comme variables d'entrée : {interdite} "
    with pytest.raises(ValueError, match=message):
        run_pipeline(prets, "default", cfg=cfg, contract=contrat)
    with pytest.raises(ValueError, match=message):
        run_pipeline(prets, {"features": ["loan_amnt", interdite]}, cfg=cfg, contract=petit_contrat)


def test_une_variable_absente_des_donnees_est_refusee(cfg, petits_prets, petit_contrat):
    with pytest.raises(ValueError, match="annual_inc"):
        run_pipeline(petits_prets.drop(columns="annual_inc"), "faible", cfg=cfg, contract=petit_contrat)


def test_sans_colonnes_de_profit_le_seuil_de_decision_est_refuse(cfg, petits_prets, petit_contrat):
    with pytest.raises(ValueError, match="total_pymnt"):
        run_pipeline(petits_prets.drop(columns="total_pymnt"), cfg=cfg, contract=petit_contrat)


def test_le_profit_est_le_rembourse_moins_le_prete(cfg):
    prets = pd.DataFrame({"funded_amnt": [10_000.0, 5_000.0], "total_pymnt": [11_200.0, 3_000.0]})
    assert _profit(prets, cfg).tolist() == [1_200.0, -2_000.0]


def test_la_probabilite_de_defaut_est_celle_de_la_classe_1():
    X = pd.DataFrame({"x": [0.0, 1.0, 2.0, 3.0]})
    modele = Pipeline([("model", DummyClassifier(strategy="prior"))]).fit(X, [0, 0, 0, 1])
    assert _default_probability(modele, X).tolist() == pytest.approx([0.25] * 4)


def test_le_contrat_est_controle_meme_avec_les_features_d_un_prereglage(
    cfg, petits_prets, petit_contrat
):
    contrat = {
        **petit_contrat,
        "features": [*petit_contrat["features"], {"name": "grade", "type": "categorical"}],
    }
    with pytest.raises(ValueError, match="interdites comme variables d'entrée : grade "):
        run_pipeline(petits_prets.assign(grade="B"), "faible", cfg=cfg, contract=contrat)


@pytest.mark.parametrize(
    "contrat",
    [
        {"version": "test", "features": ["loan_amnt", "annual_inc", "dti", "home_ownership"]},
        {"version": "test", "features": []},
        {"version": "test"},
    ],
)
@pytest.mark.parametrize("preset", ["default", {"features": ["loan_amnt", "recoveries"]}])
def test_un_contrat_present_sans_variable_lisible_est_refuse(cfg, petits_prets, contrat, preset):
    # Pris pour un contrat absent, il laisserait entrer recoveries (connue après l'octroi).
    prets = petits_prets.assign(recoveries=0.0)
    with pytest.raises(ValueError, match="Contrat de données sans variable"):
        run_pipeline(prets, preset, cfg=cfg, contract=contrat)


def test_une_feature_hors_du_contrat_est_refusee(cfg, petits_prets, petit_contrat):
    prets = petits_prets.assign(recoveries=0.0)
    with pytest.raises(ValueError, match="hors du contrat de données : recoveries"):
        run_pipeline(prets, {"features": ["loan_amnt", "recoveries"]}, cfg=cfg, contract=petit_contrat)


@pytest.mark.parametrize("nom", ["default", "rapide", "faible"])
def test_un_prereglage_resolu_se_repasse_tel_quel(cfg, petits_prets, petit_contrat, nom):
    spec = resolve_preset(nom, cfg)
    assert build_pipeline(spec, petit_contrat, cfg=cfg).steps[-1][0] == "model"
    assert run_pipeline(petits_prets, spec, cfg=cfg, contract=petit_contrat).preset == nom
