"""Règle de promotion : should_promote() (C3, puis le @champion en place), et la décision de
train_and_promote() au seuil du protocole (R3, vérification du §13), puis face au champion.

Les fixtures decisions et face_au_champion entraînent sur un MLflow local vide, sans
PostgreSQL : installer_mlflow et pipeline_sans_base viennent de conftest.py, qui impose la
ROC-AUC. C'est donc elle seule qui décide, jamais le nom du préréglage.
"""

import logging
import math

import numpy as np
import pytest
from mlflow import MlflowClient

from src.registry import (
    TrainResult,
    UnreadableChampionMetricError,
    promotion,
    should_promote,
    train_and_promote,
)
from src.registry.champion import champion_version
from src.registry.conventions import (
    DEFAULT_MODEL_ALIAS,
    DEFAULT_MODEL_NAME,
    TAG_DECISION,
    TAG_DUMMY,
    TAG_YES,
    TRAIN_EXPERIMENT,
    VERSION_TAG_DECISION_THRESHOLD,
    VERSION_TAG_ROC_AUC,
)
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


# should_promote() face au @champion en place.

CHAMPION = 0.70


@pytest.mark.parametrize(
    ("metric_value", "attendu"),
    [(0.71, True), (math.nextafter(CHAMPION, 1), True), (CHAMPION, False), (0.69, False)],
    ids=["meilleur", "juste-au-dessus", "egal", "moins-bon"],
)
def test_avec_un_champion_il_faut_faire_strictement_mieux_que_lui(metric_value, attendu):
    assert should_promote(metric_value, 0.65, champion_value=CHAMPION) is attendu


def test_au_dessus_du_seuil_mais_sous_le_champion_le_modele_n_est_pas_promu():
    # Le cas de rapide : 0,6598 atteint le seuil de 0,6502, mais pas le champion default à 0,6690.
    assert should_promote(0.6598, SEUIL) is True
    assert should_promote(0.6598, SEUIL, champion_value=0.6690) is False


def test_le_seuil_reste_exige_meme_face_a_un_champion_plus_faible():
    # Un champion sous le seuil (promu avec un ancien seuil, par exemple) ne fait pas baisser la barre.
    assert should_promote(0.64, 0.65, champion_value=0.60) is False
    assert should_promote(0.66, 0.65, champion_value=0.60) is True


@pytest.mark.parametrize(("metric_value", "attendu"), [(0.15, True), (0.18, False), (0.19, False)])
def test_face_au_champion_la_comparaison_s_inverse_aussi(metric_value, attendu):
    assert should_promote(metric_value, 0.20, greater_is_better=False, champion_value=0.18) is attendu


@pytest.mark.parametrize("valeur", [math.nan, math.inf, 1.2, -0.01])
def test_une_metrique_de_champion_hors_de_0_1_est_refusee(valeur):
    with pytest.raises(ValueError, match="champion_value"):
        should_promote(0.70, 0.65, champion_value=valeur)


@pytest.mark.parametrize("valeur", ["0.69", True])
def test_une_metrique_de_champion_qui_n_est_pas_un_nombre_reel_est_refusee(valeur):
    with pytest.raises(TypeError, match="champion_value"):
        should_promote(0.70, 0.65, champion_value=valeur)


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


# Décision de train_and_promote() face au @champion en place.

# Entraînements du scénario, dans l'ordre : cas, préréglage et ROC-AUC imposée. Le seuil du
# protocole (0,6502) est sous toutes ces valeurs, sauf la dernière.
SCENARIO = (
    ("premier", "default", 0.70),  # pas encore de champion : seul le seuil décide
    ("moins bon", "rapide", 0.69),  # au-dessus du seuil, mais sous le champion
    ("egal", "default", 0.70),  # le même score que le champion
    ("meilleur", "rapide", 0.71),  # bat le champion
    ("sous le seuil", "default", 0.60),  # le seuil reste exigé
)


@pytest.fixture(scope="module")
def face_au_champion(
    tmp_path_factory, installer_mlflow, pipeline_sans_base
) -> dict[str, tuple[TrainResult, str | None]]:
    """Les entraînements de SCENARIO, dans l'ordre, sur un MLflow vide.

    Pour chaque cas : le TrainResult, et la version de @champion juste après.
    """
    with pytest.MonkeyPatch.context() as mp:
        installer_mlflow(mp, tmp_path_factory.mktemp("face_au_champion"))
        faits = {}
        for cas, preset, roc_auc in SCENARIO:
            pipeline_sans_base(mp, roc_auc={preset: roc_auc})
            faits[cas] = (train_and_promote(preset), champion_version())
        yield faits


def test_sans_champion_le_premier_modele_au_dessus_du_seuil_est_promu(face_au_champion):
    resultat, champion = face_au_champion["premier"]

    assert resultat.champion_metric_value is None
    assert (resultat.status, resultat.promoted, resultat.model_version) == ("promoted", True, "1")
    assert champion == "1"


def test_au_dessus_du_seuil_mais_moins_bon_que_le_champion_le_modele_est_refuse(face_au_champion):
    resultat, champion = face_au_champion["moins bon"]

    assert resultat.promotion_threshold < resultat.metric_value < resultat.champion_metric_value == 0.70
    assert (resultat.status, resultat.promoted, resultat.model_version) == ("rejected", False, None)
    assert champion == "1"


def test_egal_au_champion_le_modele_est_refuse(face_au_champion):
    # Le même entraînement relancé donne la même ROC-AUC : il ne prend pas la place du champion.
    resultat, champion = face_au_champion["egal"]

    assert resultat.metric_value == resultat.champion_metric_value == 0.70
    assert (resultat.status, resultat.promoted, resultat.model_version) == ("rejected", False, None)
    assert champion == "1"


def test_meilleur_que_le_champion_le_modele_est_promu_et_prend_l_alias(face_au_champion):
    resultat, champion = face_au_champion["meilleur"]

    assert resultat.metric_value > resultat.champion_metric_value == 0.70
    assert (resultat.status, resultat.promoted, resultat.model_version) == ("promoted", True, "2")
    assert champion == "2"


def test_le_nouveau_champion_est_celui_a_battre_et_le_seuil_reste_exige(face_au_champion):
    resultat, champion = face_au_champion["sous le seuil"]

    assert resultat.champion_metric_value == 0.71
    assert resultat.metric_value < resultat.promotion_threshold
    assert (resultat.status, resultat.promoted, resultat.model_version) == ("rejected", False, None)
    assert champion == "2"


def test_chaque_version_promue_garde_la_roc_auc_que_le_suivant_devra_battre(face_au_champion):
    versions = MlflowClient().search_model_versions(f"name = '{DEFAULT_MODEL_NAME}'")

    assert {str(v.version): v.tags[VERSION_TAG_ROC_AUC] for v in versions} == {"1": "0.7", "2": "0.71"}


def test_le_tag_decision_de_chaque_run_suit_la_decision_face_au_champion(face_au_champion):
    client = MlflowClient()
    tags = {cas: client.get_run(r.run_id).data.tags[TAG_DECISION] for cas, (r, _) in face_au_champion.items()}

    assert tags == {
        "premier": "promoted",
        "moins bon": "rejected",
        "egal": "rejected",
        "meilleur": "promoted",
        "sous le seuil": "rejected",
    }


def test_un_refus_face_au_champion_dit_pourquoi_dans_les_logs(mlflow_vide, monkeypatch, pipeline_sans_base, caplog):
    pipeline_sans_base(monkeypatch, roc_auc={"default": 0.70, "rapide": 0.69})
    train_and_promote("default")

    with caplog.at_level(logging.WARNING, logger=promotion.__name__):
        resultat = train_and_promote("rapide")

    assert resultat.status == "rejected"
    assert f"@{DEFAULT_MODEL_ALIAS} version 1 à 0.7000" in caplog.text
    assert "pas meilleur que le champion en place" in caplog.text


def test_un_champion_sans_roc_auc_lisible_est_remplace_des_le_seuil(
    mlflow_vide, monkeypatch, pipeline_sans_base, caplog
):
    # Le modèle factice (scripts/register_dummy_model.py, tag factice=oui) n'a pas de tag
    # roc_auc_val : le premier modèle entraîné qui atteint le seuil le remplace, et les logs le
    # signalent.
    client = MlflowClient()
    client.create_registered_model(DEFAULT_MODEL_NAME)
    factice = client.create_model_version(
        DEFAULT_MODEL_NAME,
        source=mlflow_vide.as_uri(),
        tags={VERSION_TAG_DECISION_THRESHOLD: "0.5", TAG_DUMMY: TAG_YES},
    )
    client.set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, str(factice.version))
    pipeline_sans_base(monkeypatch, roc_auc={"default": 0.66})

    with caplog.at_level(logging.WARNING):
        resultat = train_and_promote("default")

    assert resultat.champion_metric_value is None
    assert (resultat.status, resultat.promoted, resultat.model_version) == ("promoted", True, "2")
    assert champion_version() == "2"
    assert VERSION_TAG_ROC_AUC in caplog.text
    assert "modèle factice" in caplog.text


@pytest.mark.parametrize("valeur", [None, "", "0,6690", "nan", "1.5"])
def test_un_vrai_champion_sans_roc_auc_lisible_arrete_l_entrainement_sans_run_ni_version(
    mlflow_vide, monkeypatch, pipeline_sans_base, valeur
):
    # Le cas relevé en revue de #88 : un tag saisi à la main (0,6690 avec une virgule), vide ou
    # absent. rapide à 0,6598 serait promu comme s'il n'y avait pas de champion : il ne l'est pas.
    client = MlflowClient()
    client.create_registered_model(DEFAULT_MODEL_NAME)
    tags = {VERSION_TAG_DECISION_THRESHOLD: "0.38"}
    if valeur is not None:
        tags[VERSION_TAG_ROC_AUC] = valeur
    champion = client.create_model_version(DEFAULT_MODEL_NAME, source=mlflow_vide.as_uri(), tags=tags)
    client.set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, str(champion.version))
    pipeline_sans_base(monkeypatch, roc_auc={"rapide": 0.6598})

    with pytest.raises(UnreadableChampionMetricError, match=VERSION_TAG_ROC_AUC):
        train_and_promote("rapide")

    assert champion_version() == "1"
    # MLflow donne les numéros en entiers ici ; le projet les écrit en texte, comme champion_version().
    assert [str(v.version) for v in client.search_model_versions(f"name='{DEFAULT_MODEL_NAME}'")] == ["1"]
    experience = client.get_experiment_by_name(TRAIN_EXPERIMENT)
    assert experience is None or client.search_runs([experience.experiment_id]) == []
