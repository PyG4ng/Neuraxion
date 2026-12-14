"""Tests de train_and_promote() (R2), sur un MLflow local et sans PostgreSQL.

Le scénario du module suit la vie de l'application : le premier entraînement (default) est promu,
rapide le bat et prend l'alias, puis faible est refusé. Les fixtures installer_mlflow, mlflow_vide
et pipeline_sans_base viennent de conftest.py : la ROC-AUC y est imposée, 0,80 pour default (le
module la fixe), 0,90 pour rapide et 0,50 pour faible.
"""

import dataclasses
import logging

import mlflow
import pytest
from mlflow import MlflowClient
from mlflow.exceptions import MlflowException

from src.api.schemas import TrainResponse
from src.registry import TrainResult, load_champion, promotion, train_and_promote
from src.registry.champion import champion_version
from src.registry.conventions import (
    CONFIG_ARTIFACT_PATH,
    CONTRACT_ARTIFACT_PATH,
    DEFAULT_MODEL_NAME,
    TAG_DECISION,
    TAG_PROTOCOL,
    TRAIN_EXPERIMENT,
    VERSION_TAG_CONTRACT,
    VERSION_TAG_DECISION_THRESHOLD,
    VERSION_TAG_ROC_AUC,
)
from src.registry.tracking import serving_example
from src.training import METRIC_KEYS, PipelineResult, load_config, load_contract

PRESETS = ("default", "rapide", "faible")
# Sous les 0,90 de rapide : rapide doit battre le champion default pour prendre sa place.
ROC_AUC_DEFAULT = 0.80


@dataclasses.dataclass(frozen=True)
class Entrainement:
    pipeline: PipelineResult  # ce que run_pipeline() a renvoyé
    resultat: TrainResult  # ce que train_and_promote() a renvoyé
    champion: str | None  # version de @champion juste après


@pytest.fixture(scope="module")
def entrainements(tmp_path_factory, installer_mlflow, pipeline_sans_base) -> dict[str, Entrainement]:
    """default, rapide puis faible sur un MLflow vide, une fois pour le module."""
    with pytest.MonkeyPatch.context() as mp:
        installer_mlflow(mp, tmp_path_factory.mktemp("entrainements"))
        pipelines = pipeline_sans_base(mp, roc_auc={"default": ROC_AUC_DEFAULT})
        faits = {}
        for preset in PRESETS:
            resultat = train_and_promote(preset)
            faits[preset] = Entrainement(pipelines[-1], resultat, champion_version())
        yield faits


def modeles_du_run(run_id: str) -> list:
    """Modèles enregistrés par un run : MLflow 3 les range à part, pas dans les artefacts du run."""
    run = MlflowClient().get_run(run_id)
    return mlflow.search_logged_models(
        experiment_ids=[run.info.experiment_id],
        filter_string=f"source_run_id = '{run_id}'",
        output_format="list",
    )


# Ce que demande l'issue de R2.


def test_rapide_cree_une_version_et_deplace_l_alias(entrainements):
    rapide = entrainements["rapide"].resultat

    assert (rapide.status, rapide.promoted, rapide.model_version) == ("promoted", True, "2")
    assert entrainements["default"].champion == "1"
    assert entrainements["rapide"].champion == "2"


def test_chaque_entrainement_est_compare_au_champion_du_moment(entrainements):
    # default arrive sans champion, rapide doit battre default, puis faible doit battre rapide.
    champions = {preset: fait.resultat.champion_metric_value for preset, fait in entrainements.items()}

    assert champions == {
        "default": None,
        "rapide": ROC_AUC_DEFAULT,
        "faible": entrainements["rapide"].pipeline.metric_value,
    }


def test_faible_est_refuse_et_l_alias_ne_bouge_pas(entrainements):
    faible = entrainements["faible"].resultat
    versions = MlflowClient().search_model_versions(f"name = '{DEFAULT_MODEL_NAME}'")

    assert (faible.status, faible.promoted, faible.model_version) == ("rejected", False, None)
    assert entrainements["faible"].champion == "2"
    assert sorted(str(v.version) for v in versions) == ["1", "2"]


def test_les_runs_sont_dans_credit_train_avec_leurs_parametres_et_metriques(entrainements):
    client = MlflowClient()
    for preset, fait in entrainements.items():
        run = client.get_run(fait.resultat.run_id)

        assert client.get_experiment(run.info.experiment_id).name == TRAIN_EXPERIMENT
        assert run.info.run_name == f"train-{preset}"
        assert run.data.tags[TAG_DECISION] == fait.resultat.status
        assert run.data.tags[TAG_PROTOCOL] == str(load_config()["protocol_version"])
        # MLflow garde les paramètres comme du texte.
        assert run.data.params == {cle: str(valeur) for cle, valeur in fait.pipeline.params.items()}
        assert set(run.data.metrics) == {*METRIC_KEYS, "duration_s"}
        assert run.data.metrics["roc_auc"] == fait.resultat.metric_value


# Contenu des runs et de la version promue.


def test_chaque_run_garde_son_modele_le_contrat_et_le_protocole(entrainements):
    client = MlflowClient()
    for fait in entrainements.values():
        artefacts = {
            fichier.path
            for dossier in (CONTRACT_ARTIFACT_PATH, CONFIG_ARTIFACT_PATH)
            for fichier in client.list_artifacts(fait.resultat.run_id, dossier)
        }

        assert artefacts == {"contract/features.yaml", "config/training.yaml"}
        # Le modèle refusé reste lui aussi dans son run, sans version.
        assert len(modeles_du_run(fait.resultat.run_id)) == 1


def test_une_version_n_est_creee_qu_une_fois_le_run_ferme(entrainements):
    # Un run qui n'a pas pu être fermé ne laisse donc pas de version sans tags.
    client = MlflowClient()
    for preset in ("default", "rapide"):
        resultat = entrainements[preset].resultat
        run = client.get_run(resultat.run_id)
        version = client.get_model_version(DEFAULT_MODEL_NAME, resultat.model_version)

        assert run.info.status == "FINISHED"
        assert version.creation_timestamp >= run.info.end_time


def test_la_version_promue_porte_les_tags_lus_par_l_api(entrainements):
    rapide = entrainements["rapide"]
    version = MlflowClient().get_model_version(DEFAULT_MODEL_NAME, "2")

    assert version.run_id == rapide.resultat.run_id
    assert version.tags[VERSION_TAG_DECISION_THRESHOLD] == str(rapide.pipeline.decision_threshold)
    assert version.tags[VERSION_TAG_ROC_AUC] == str(rapide.pipeline.metric_value)
    assert version.tags[VERSION_TAG_CONTRACT] == str(load_contract()["version"])


def test_le_resultat_est_la_reponse_de_post_train(entrainements):
    seuil = load_config()["promotion"]["threshold"]
    for fait in entrainements.values():
        resultat = fait.resultat

        # POST /train (A3) renvoie le TrainResult tel quel : le schéma de sa réponse l'accepte.
        TrainResponse(**dataclasses.asdict(resultat))
        assert resultat.metric_name == "roc_auc"
        assert resultat.metric_value == fait.pipeline.metric_value
        assert resultat.promotion_threshold == seuil
        assert resultat.decision_threshold == fait.pipeline.decision_threshold


# Le champion entraîné, vu par l'API.


def test_load_champion_charge_le_modele_promu(entrainements):
    rapide = entrainements["rapide"].pipeline
    champion = load_champion()
    exemple = serving_example(rapide.input_example)

    assert champion.version == "2"
    assert champion.decision_threshold == rapide.decision_threshold
    assert list(champion.features) == rapide.features
    assert champion.model.predict_proba(exemple[list(champion.features)]).shape == (len(exemple), 2)


def test_l_api_accepte_le_champion_entraine(entrainements):
    served_model = pytest.importorskip("src.api.served_model", reason="src/api/served_model.py (A2) absent")
    contrat = load_contract()
    noms = [f["name"] for f in contrat["features"]]
    categorielles = [f["name"] for f in contrat["features"] if f["type"] == "categorical"]

    servi = served_model.adapt_champion(load_champion(), noms, categorielles)

    assert servi.version == "2"


# Refus et échec sur un MLflow vide.


def test_un_refus_sur_un_mlflow_vide_ne_cree_ni_modele_ni_alias(mlflow_vide, monkeypatch, pipeline_sans_base, caplog):
    pipeline_sans_base(monkeypatch)

    with caplog.at_level(logging.WARNING, logger=promotion.__name__):
        resultat = train_and_promote("faible")

    assert resultat.status == "rejected"
    assert MlflowClient().search_registered_models() == []
    assert champion_version() is None
    assert "refusé" in caplog.text


def test_un_entrainement_qui_echoue_ne_laisse_aucun_run(mlflow_vide, monkeypatch):
    def panne(**_):
        raise RuntimeError("table d'entraînement vide")

    monkeypatch.setattr(promotion, "run_pipeline", panne)

    with pytest.raises(RuntimeError, match="table d'entraînement vide"):
        train_and_promote("default")
    assert MlflowClient().get_experiment_by_name(TRAIN_EXPERIMENT) is None


def test_un_modele_hors_du_contrat_est_refuse_meme_au_dessus_du_seuil(
    mlflow_vide, monkeypatch, pipeline_sans_base, caplog
):
    # faible n'utilise que loan_amnt et annual_inc : l'API (A2) refuserait de le servir.
    pipeline_sans_base(monkeypatch, {"faible": 0.90})

    with caplog.at_level(logging.WARNING, logger=promotion.__name__):
        resultat = train_and_promote("faible")

    assert (resultat.status, resultat.promoted, resultat.model_version) == ("rejected", False, None)
    assert MlflowClient().get_run(resultat.run_id).data.tags[TAG_DECISION] == "rejected"
    assert MlflowClient().search_registered_models() == []
    assert "absentes du modèle" in caplog.text


@pytest.mark.parametrize("seuil", [float("nan"), 1.5])
def test_un_seuil_de_decision_invalide_ne_laisse_ni_run_ni_version(mlflow_vide, monkeypatch, pipeline_sans_base, seuil):
    pipeline_sans_base(monkeypatch)
    entrainer = promotion.run_pipeline
    monkeypatch.setattr(
        promotion, "run_pipeline", lambda **kw: dataclasses.replace(entrainer(**kw), decision_threshold=seuil)
    )

    with pytest.raises(ValueError, match="Seuil de décision de default invalide"):
        train_and_promote("default")
    assert MlflowClient().get_experiment_by_name(TRAIN_EXPERIMENT) is None
    assert MlflowClient().search_registered_models() == []


def test_une_promotion_qui_echoue_ne_marque_pas_le_run_promu(mlflow_vide, monkeypatch, pipeline_sans_base):
    pipeline_sans_base(monkeypatch)

    def panne(*_, **__):
        raise RuntimeError("registre indisponible")

    monkeypatch.setattr(promotion.mlflow, "register_model", panne)

    with pytest.raises(RuntimeError, match="registre indisponible"):
        train_and_promote("default")
    client = MlflowClient()
    (run,) = client.search_runs([client.get_experiment_by_name(TRAIN_EXPERIMENT).experiment_id])
    assert TAG_DECISION not in run.data.tags
    assert champion_version() is None


def test_le_controle_des_variables_lit_le_modele(mlflow_vide, monkeypatch, pipeline_sans_base):
    # Le modèle de faible n'a que deux variables, même si son résultat annonce celles du contrat :
    # l'API lit feature_names_in_ sur le modèle, et le refuserait.
    pipeline_sans_base(monkeypatch, {"faible": 0.90})
    entrainer = promotion.run_pipeline
    contrat = [f["name"] for f in load_contract()["features"]]
    monkeypatch.setattr(
        promotion, "run_pipeline", lambda **kw: dataclasses.replace(entrainer(**kw), features=contrat)
    )

    resultat = train_and_promote("faible")

    assert (resultat.status, resultat.model_version) == ("rejected", None)
    assert MlflowClient().search_registered_models() == []


def test_un_tag_decision_impossible_a_ecrire_ne_cache_pas_la_promotion(
    mlflow_vide, monkeypatch, pipeline_sans_base, caplog
):
    pipeline_sans_base(monkeypatch)
    set_tag = MlflowClient.set_tag

    def panne_du_tag_decision(client, run_id, key, value, *args, **kwargs):
        if key == TAG_DECISION:
            raise MlflowException("serveur indisponible")
        return set_tag(client, run_id, key, value, *args, **kwargs)

    monkeypatch.setattr(MlflowClient, "set_tag", panne_du_tag_decision)

    with caplog.at_level(logging.ERROR, logger=promotion.__name__):
        resultat = train_and_promote("default")

    # La promotion a eu lieu : POST /train doit la renvoyer, pas répondre 500.
    assert (resultat.status, resultat.promoted, resultat.model_version) == ("promoted", True, "1")
    assert champion_version() == "1"
    assert TAG_DECISION not in MlflowClient().get_run(resultat.run_id).data.tags
    assert "n'a pas pu être écrit" in caplog.text
    assert "serveur indisponible" not in caplog.text  # seul le type de l'erreur est écrit
