"""Tests de pipeline.py : contrôles d'entrée (C2), puis pipeline scikit-learn et enchaînement (M2).

Tirage de l'entraînement, colonnes d'entrée, contrat obligatoire, profit, probabilité de
défaut, étapes du pipeline (types, V2, T1 et T2, modèle), ajustement sur l'entraînement seul,
entrée au format de /predict, ordre des lignes, cible à une seule classe, durée des prêts et
source des données.
"""

import pickle
import re

import numpy as np
import pandas as pd
import pytest
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline

from src.training import SKOPS_TRUSTED_TYPES, build_pipeline, load_contract, resolve_preset, run_pipeline
from src.training.config import CONTRACT_PATH
from src.training.pipeline import V2_RATIOS, _default_probability, _profit, add_v2_ratios


@pytest.fixture
def contrat_v2(petit_contrat) -> dict:
    """Petit contrat, plus revol_bal : les trois colonnes des ratios de V2 y sont."""
    revol_bal = {"name": "revol_bal", "type": "numeric", "unit": "dollars"}
    return {**petit_contrat, "features": [*petit_contrat["features"], revol_bal]}


@pytest.fixture
def prets_v2(petits_prets) -> pd.DataFrame:
    """Petits prêts, plus revol_bal."""
    return petits_prets.assign(revol_bal=np.linspace(0, 40_000, len(petits_prets)).round())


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


@pytest.mark.parametrize("contrat", [{}, {"version": "v0", "features": []}])
@pytest.mark.parametrize("preset", ["default", "faible"])
def test_sans_contrat_qui_liste_les_variables_rien_n_est_entraine(cfg, petits_prets, contrat, preset):
    # Sans contrat, recoveries (connue après l'octroi) pourrait entrer dans le modèle.
    prets = petits_prets.assign(recoveries=0.0)
    with pytest.raises(ValueError, match="Contrat de données sans variables"):
        run_pipeline(prets, preset, cfg=cfg, contract=contrat)


@pytest.mark.parametrize("nom", ["default", "rapide", "faible"])
def test_un_prereglage_resolu_se_repasse_tel_quel(cfg, petits_prets, petit_contrat, nom):
    spec = resolve_preset(nom, cfg)
    assert build_pipeline(spec, petit_contrat, cfg=cfg).steps[-1][0] == "model"
    assert run_pipeline(petits_prets, spec, cfg=cfg, contract=petit_contrat).preset == nom


@pytest.mark.parametrize(
    "section",
    [
        {"forbidden_columns": {"post_octroi": ["recoveries"]}},
        {"service_columns": {"evaluation": ["recoveries"]}},
    ],
)
def test_une_colonne_interdite_par_le_contrat_est_refusee(cfg, petits_prets, petit_contrat, section):
    contrat = {
        **petit_contrat,
        "features": [*petit_contrat["features"], {"name": "recoveries", "type": "numeric"}],
        **section,
    }
    with pytest.raises(ValueError, match="interdites comme variables d'entrée : recoveries "):
        run_pipeline(petits_prets.assign(recoveries=0.0), "default", cfg=cfg, contract=contrat)


def test_les_etapes_du_pipeline_suivent_les_variables(cfg, petit_contrat, contrat_v2):
    v1 = build_pipeline({"variables": "V1"}, petit_contrat, cfg=cfg)
    v2 = build_pipeline({"variables": "V2"}, contrat_v2, cfg=cfg)
    assert [name for name, _ in v1.steps] == ["types", "transformation", "model"]
    assert [name for name, _ in v2.steps] == ["types", "variables", "transformation", "model"]


@pytest.mark.parametrize(
    "modele, classe",
    [
        ("logistic_regression", LogisticRegression),
        ("hist_gradient_boosting", HistGradientBoostingClassifier),
        ("random_forest", RandomForestClassifier),
    ],
)
def test_le_modele_du_prereglage_recoit_la_graine(cfg, petit_contrat, modele, classe):
    model = build_pipeline({"model": modele}, petit_contrat, cfg=cfg).named_steps["model"]
    assert isinstance(model, classe)
    assert model.random_state == cfg["seed"]


def test_les_model_params_sont_transmis(cfg, petit_contrat):
    model = build_pipeline({"model_params": {"C": 0.01}}, petit_contrat, cfg=cfg).named_steps["model"]
    assert model.C == 0.01
    assert model.max_iter == 2000
    with pytest.raises(ValueError, match="model_params refusés"):
        build_pipeline({"model_params": {"profondeur": 3}}, petit_contrat, cfg=cfg)


def test_les_ratios_de_v2():
    X = pd.DataFrame(
        {
            "loan_amnt": [10_000.0, 5_000.0, 8_000.0],
            "annual_inc": [50_000.0, 0.0, np.nan],
            "revol_bal": [2_500.0, 1_000.0, 300.0],
        }
    )
    out = add_v2_ratios(X)
    assert list(out.columns) == [*X.columns, *V2_RATIOS]
    assert out.loc[0, "loan_amnt_to_income"] == pytest.approx(0.2)
    assert out.loc[0, "revol_bal_to_income"] == pytest.approx(0.05)
    # Revenu nul ou manquant : ratio manquant, remplacé ensuite par la médiane.
    assert out.loc[1:, list(V2_RATIOS)].isna().all().all()


def test_v2_sans_ses_colonnes_est_refuse(cfg, petit_contrat):
    with pytest.raises(ValueError, match="V2 a besoin"):
        build_pipeline({"variables": "V2"}, petit_contrat, cfg=cfg)  # pas de revol_bal


def test_v2_garde_les_colonnes_brutes_en_entree(cfg, prets_v2, contrat_v2):
    result = run_pipeline(prets_v2, {"variables": "V2"}, cfg=cfg, contract=contrat_v2)
    assert result.features == [f["name"] for f in contrat_v2["features"]]
    noms = list(result.model[:-1].get_feature_names_out())
    assert "numeriques__loan_amnt_to_income" in noms
    assert "numeriques__revol_bal_to_income" in noms


def test_t2_ajoute_indicateurs_log_et_modalites_rares(cfg, petit_contrat):
    n = 200
    X = pd.DataFrame(
        {
            "loan_amnt": np.linspace(1_000, 30_000, n),
            "annual_inc": np.r_[np.full(10, np.nan), np.linspace(20_000, 150_000, n - 10)],
            "dti": np.linspace(0, 35, n),
            "home_ownership": ["RENT"] * 120 + ["MORTGAGE"] * 79 + ["OTHER"],  # OTHER : 0,5 %
        }
    )
    t2 = build_pipeline({"transformation": "T2"}, petit_contrat, cfg=cfg).fit(X, np.resize([0, 0, 0, 1], n))
    noms = list(t2[:-1].get_feature_names_out())

    assert {"montants__loan_amnt", "montants__annual_inc", "numeriques__dti"} <= set(noms)
    # Un indicateur pour la seule variable qui a des manquants à l'entraînement.
    manquants = [nom for nom in noms if nom.startswith("manquants__")]
    assert manquants == ["manquants__missingindicator_annual_inc"]
    assert "categorielles__home_ownership_infrequent_sklearn" in noms
    assert "categorielles__home_ownership_OTHER" not in noms
    # Les noms ne suffisent pas : sans log1p, les montants seraient seulement standardisés.
    sortie = t2[:-1].transform(X)
    log_montant = np.log1p(X["loan_amnt"])
    attendu = (log_montant - log_montant.mean()) / log_montant.std(ddof=0)
    np.testing.assert_allclose(sortie[:, noms.index("montants__loan_amnt")], attendu)


def test_le_pipeline_n_apprend_que_sur_l_entrainement(cfg, petits_prets, petit_contrat):
    # Une modalité et des valeurs qui n'existent qu'en 2014 (validation) : si l'ajustement voyait
    # la validation, le one-hot connaîtrait NONE et la moyenne de dti dépasserait 35.
    prets = petits_prets.copy()
    en_2014 = prets["issue_d"].dt.year == 2014
    prets.loc[en_2014, "home_ownership"] = "NONE"
    prets.loc[en_2014, "dti"] = 1_000.0
    result = run_pipeline(prets, "default", cfg=cfg, contract=petit_contrat)

    transformation = result.model.named_steps["transformation"]
    noms = list(transformation.get_feature_names_out())
    assert "categorielles__home_ownership_RENT" in noms
    assert "categorielles__home_ownership_NONE" not in noms
    numeriques = transformation.named_transformers_["numeriques"]
    moyenne_dti = numeriques.named_steps["scaler"].mean_[list(numeriques.feature_names_in_).index("dti")]
    assert moyenne_dti < 35


def test_le_pipeline_accepte_une_demande_de_predict(cfg, petits_prets, petit_contrat):
    result = run_pipeline(petits_prets, "default", cfg=cfg, contract=petit_contrat)
    # Format de served_model.frame (A2, #49) : float64 pour les nombres, object avec NaN sinon.
    demande = pd.DataFrame(
        {
            "loan_amnt": pd.Series([12_000.0], dtype="float64"),
            "annual_inc": pd.Series([60_000.0], dtype="float64"),
            "dti": pd.Series([np.nan], dtype="float64"),
            "home_ownership": pd.Series([np.nan], dtype=object),
        }
    )
    proba = result.model.predict_proba(demande)
    assert proba.shape == (1, 2)
    assert list(result.model.classes_) == [0, 1]

    inconnue = demande.assign(home_ownership=pd.Series(["ANY"], dtype=object))
    assert 0 <= result.model.predict_proba(inconnue)[0, 1] <= 1
    # Types nullables et None : mêmes manquants, même probabilité.
    nullable = demande.astype({"loan_amnt": "Int64"}).assign(home_ownership=pd.Series([None], dtype=object))
    assert result.model.predict_proba(nullable)[0, 1] == pytest.approx(proba[0, 1])


def test_le_modele_entraine_se_recharge_a_l_identique(cfg, prets_v2, contrat_v2):
    result = run_pipeline(prets_v2, {"variables": "V2", "transformation": "T2"}, cfg=cfg, contract=contrat_v2)
    copie = pickle.loads(pickle.dumps(result.model))
    X = result.input_example
    np.testing.assert_array_equal(copie.predict_proba(X), result.model.predict_proba(X))


@pytest.mark.parametrize("partie, annees", [("l'entraînement", [2012, 2013]), ("la validation", [2014])])
def test_une_cible_a_une_seule_classe_est_refusee(cfg, petits_prets, petit_contrat, partie, annees):
    prets = petits_prets.copy()
    prets.loc[prets["issue_d"].dt.year.isin(annees), "loan_status"] = "Fully Paid"
    with pytest.raises(ValueError, match=re.escape(f"qu'une classe dans {partie}")):
        run_pipeline(prets, "default", cfg=cfg, contract=petit_contrat)


@pytest.mark.parametrize("preset", [{"sample_size": 30}, {"model": "random_forest"}])
def test_l_ordre_des_lignes_ne_change_pas_le_resultat(cfg, petits_prets, petit_contrat, preset):
    a = run_pipeline(petits_prets, preset, cfg=cfg, contract=petit_contrat)
    b = run_pipeline(petits_prets.sample(frac=1, random_state=7), preset, cfg=cfg, contract=petit_contrat)
    assert a.metrics == b.metrics
    assert a.decision_threshold == b.decision_threshold
    pd.testing.assert_frame_equal(
        a.input_example.reset_index(drop=True), b.input_example.reset_index(drop=True)
    )


def test_la_source_des_donnees_est_tracee(cfg, petits_prets, petit_contrat, monkeypatch):
    result = run_pipeline(petits_prets, "faible", cfg=cfg, contract=petit_contrat)
    assert result.params["data_source"] == "dataframe"
    assert "stub" not in result.params

    # Sans df, read_training_frame() (D1) fournit les prêts.
    monkeypatch.setattr("src.data.read_training_frame", lambda: petits_prets, raising=False)
    lus = run_pipeline(preset="faible", cfg=cfg, contract=petit_contrat)
    assert lus.params["data_source"] == "postgresql"
    assert lus.n_train == result.n_train


def test_sans_df_ni_d1_rien_n_est_entraine(cfg, petit_contrat, monkeypatch):
    # Jamais d'entraînement en silence sur des prêts factices.
    monkeypatch.delattr("src.data.read_training_frame", raising=False)
    with pytest.raises(RuntimeError, match="read_training_frame"):
        run_pipeline(preset="faible", cfg=cfg, contract=petit_contrat)


@pytest.mark.parametrize("duree", [" 60 months", 60, None, 36.5, "36 years"])
def test_un_pret_d_une_autre_duree_est_refuse(cfg, petits_prets, petit_contrat, duree):
    # Toute la cellule compte, pas son premier nombre, et toutes les lignes sont contrôlées :
    # le prêt fautif est au milieu du tableau.
    prets = petits_prets.assign(term=" 36 months")
    prets["term"] = prets["term"].astype(object)
    prets.loc[prets.index[len(prets) // 2], "term"] = duree
    with pytest.raises(ValueError, match=r"pas de 36 mois \(valeur autre ou manquante\) pour 1 des 60 prêts"):
        run_pipeline(prets, "default", cfg=cfg, contract=petit_contrat)


@pytest.mark.parametrize("duree", [" 36 months", "36 months", "36", 36, 36.0])
def test_des_prets_de_36_mois_passent_avec_la_colonne_term(cfg, petits_prets, petit_contrat, duree):
    sans = run_pipeline(petits_prets, "default", cfg=cfg, contract=petit_contrat)
    avec = run_pipeline(petits_prets.assign(term=duree), "default", cfg=cfg, contract=petit_contrat)
    assert avec.metrics == sans.metrics


def test_raccord_avec_le_contrat_c1(cfg):
    synthetic = pytest.importorskip("src.data.synthetic")
    if not CONTRACT_PATH.exists():
        pytest.skip("contracts/features.yaml absent : branche antérieure à C1.")
    contrat = load_contract()
    prets = synthetic.make_synthetic_loans(2000, cfg["seed"], contract=contrat)
    for preset in ("default", {"variables": "V2"}, {"transformation": "T2"}):
        result = run_pipeline(prets, preset, cfg=cfg, contract=contrat)
        assert result.features == [f["name"] for f in contrat["features"]]
        assert 0 <= result.metric_value <= 1


def test_le_profit_absent_est_refuse_avant_l_entrainement(cfg, petits_prets, petit_contrat, monkeypatch):
    def entrainement_interdit(*args, **kwargs):
        raise AssertionError("build_pipeline ne doit pas être appelé sans colonnes de profit.")

    monkeypatch.setattr("src.training.pipeline.build_pipeline", entrainement_interdit)
    with pytest.raises(ValueError, match="total_pymnt"):
        run_pipeline(petits_prets.drop(columns="total_pymnt"), cfg=cfg, contract=petit_contrat)


@pytest.mark.parametrize(
    "preset",
    [
        {"variables": "V2", "transformation": "T2"},
        {"model": "hist_gradient_boosting"},
        {"model": "random_forest", "model_params": {"n_estimators": 5}},
    ],
)
def test_le_modele_s_enregistre_au_format_skops_de_mlflow(cfg, prets_v2, contrat_v2, preset):
    sio = pytest.importorskip("skops.io")
    result = run_pipeline(prets_v2, preset, cfg=cfg, contract=contrat_v2)
    data = sio.dumps(result.model)
    # Tout type que skops n'autorise pas d'office doit figurer dans SKOPS_TRUSTED_TYPES.
    assert set(sio.get_untrusted_types(data=data)) <= set(SKOPS_TRUSTED_TYPES)
    copie = sio.loads(data, trusted=list(SKOPS_TRUSTED_TYPES))
    X = result.input_example
    np.testing.assert_array_equal(copie.predict_proba(X), result.model.predict_proba(X))
