"""Règle de promotion du §6 du cahier des charges : should_promote() (C3), puis la décision de
train_and_promote() au seuil du protocole (R3, vérification du §13).

La fixture decisions entraîne sur un MLflow local vide, sans PostgreSQL : installer_mlflow et
pipeline_sans_base viennent de conftest.py, qui impose la ROC-AUC. Les trois entraînements sont
ceux du même préréglage, default : seule la ROC-AUC change, et c'est elle qui décide.
"""

import math

import numpy as np
import pytest
from mlflow import MlflowClient

from src.registry import TrainResult, should_promote, train_and_promote
from src.registry.champion import champion_version
from src.registry.conventions import DEFAULT_MODEL_NAME, TAG_DECISION
from src.training import load_config

SEUIL = load_config()["promotion"]["threshold"]
# Le flottant juste sous le seuil, le seuil lui-même et le flottant juste au-dessus.
ROC_AUC_IMPOSEES = {"sous": math.nextafter(SEUIL, 0), "au seuil": SEUIL, "au-dessus": math.nextafter(SEUIL, 1)}


@pytest.mark.parametrize(("metric_value", "attendu"), [(0.71, True), (0.65, True), (0.6499, False)])
def test_un_modele_est_promu_si_sa_metrique_atteint_le_seuil(metric_value, attendu):
    assert should_promote(metric_value, 0.65) is attendu


@pytest.mark.parametrize(("metric_value", "attendu"), [(0.10, True), (0.20, True), (0.30, False)])
def test_si_une_valeur_basse_est_meilleure_la_comparaison_s_inverse(metric_value, attendu):
    assert should_promote(metric_value, 0.20, greater_is_better=False) is attendu


def test_les_nombres_numpy_sont_acceptes_et_la_reponse_est_un_booleen_python():
    assert should_promote(np.float64(0.70), np.float64(0.65)) is True
    assert should_promote(np.float32(0.60), 0.65) is False


def test_le_protocole_du_depot_donne_des_valeurs_acceptees():
    promotion = load_config()["promotion"]
    seuil = promotion["threshold"]
    assert should_promote(seuil, seuil, promotion["greater_is_better"]) is True


@pytest.mark.parametrize("valeur", [math.nan, math.inf, -math.inf])
def test_une_valeur_non_finie_est_refusee(valeur):
    with pytest.raises(ValueError):
        should_promote(valeur, 0.65)
    with pytest.raises(ValueError):
        should_promote(0.70, valeur)


@pytest.mark.parametrize("valeur", [1.2, -0.01, 1.0001])
def test_une_valeur_hors_de_0_1_est_refusee(valeur):
    # Une ROC-AUC est entre 0 et 1 : une autre valeur vient d'un fichier mal écrit.
    with pytest.raises(ValueError, match="entre 0 et 1"):
        should_promote(valeur, 0.65)
    with pytest.raises(ValueError, match="entre 0 et 1"):
        should_promote(0.70, valeur)


def test_les_bornes_0_et_1_sont_acceptees():
    assert should_promote(1.0, 1.0) is True
    assert should_promote(0.0, 0.0) is True


@pytest.mark.parametrize("valeur", ["0.70", None, True])
def test_une_valeur_qui_n_est_pas_un_nombre_reel_est_refusee(valeur):
    with pytest.raises(TypeError):
        should_promote(valeur, 0.65)
    with pytest.raises(TypeError):
        should_promote(0.70, valeur)


@pytest.mark.parametrize("sens", ["true", 1, None])
def test_un_sens_qui_n_est_pas_un_booleen_est_refuse(sens):
    with pytest.raises(TypeError):
        should_promote(0.70, 0.65, greater_is_better=sens)


def test_la_frontiere_est_exactement_le_seuil_du_protocole():
    # metric_new >= threshold : le seuil est promu, le flottant juste en dessous ne l'est pas.
    assert should_promote(ROC_AUC_IMPOSEES["sous"], SEUIL) is False
    assert should_promote(ROC_AUC_IMPOSEES["au seuil"], SEUIL) is True
    assert should_promote(ROC_AUC_IMPOSEES["au-dessus"], SEUIL) is True


# Décision de train_and_promote() au seuil du protocole (§13).


@pytest.fixture(scope="module")
def decisions(tmp_path_factory, installer_mlflow, pipeline_sans_base) -> dict[str, tuple[TrainResult, str | None]]:
    """default sous le seuil, au seuil, puis au-dessus, sur un MLflow vide.

    Pour chaque cas : le TrainResult, et la version de @champion juste après. Un code qui
    déciderait d'après le nom du préréglage donnerait trois fois la même décision.
    """
    with pytest.MonkeyPatch.context() as mp:
        installer_mlflow(mp, tmp_path_factory.mktemp("decisions"))
        faits = {}
        for cas, roc_auc in ROC_AUC_IMPOSEES.items():
            pipeline_sans_base(mp, roc_auc={"default": roc_auc})
            faits[cas] = (train_and_promote("default"), champion_version())
        yield faits


def test_juste_sous_le_seuil_le_modele_est_refuse(decisions):
    resultat, champion = decisions["sous"]

    assert resultat.metric_value < resultat.promotion_threshold == SEUIL
    assert (resultat.status, resultat.promoted, resultat.model_version) == ("rejected", False, None)
    assert champion is None


def test_au_seuil_exactement_le_modele_est_promu(decisions):
    resultat, champion = decisions["au seuil"]

    assert resultat.metric_value == resultat.promotion_threshold == SEUIL
    assert (resultat.status, resultat.promoted, resultat.model_version) == ("promoted", True, "1")
    assert champion == "1"


def test_au_dessus_du_seuil_le_modele_est_promu_et_prend_l_alias(decisions):
    resultat, champion = decisions["au-dessus"]

    assert resultat.metric_value > resultat.promotion_threshold == SEUIL
    assert (resultat.status, resultat.promoted, resultat.model_version) == ("promoted", True, "2")
    assert champion == "2"


def test_le_tag_decision_de_chaque_run_suit_la_decision(decisions):
    client = MlflowClient()
    tags = {cas: client.get_run(resultat.run_id).data.tags[TAG_DECISION] for cas, (resultat, _) in decisions.items()}
    versions = client.search_model_versions(f"name = '{DEFAULT_MODEL_NAME}'")

    assert tags == {"sous": "rejected", "au seuil": "promoted", "au-dessus": "promoted"}
    # Seuls les deux modèles promus ont une version.
    assert {v.run_id for v in versions} == {decisions["au seuil"][0].run_id, decisions["au-dessus"][0].run_id}
