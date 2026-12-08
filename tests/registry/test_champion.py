"""Tests de load_champion() et du modèle factice (R1), sans réseau et sans serveur.

Chaque MLflow de ces tests est une base SQLite dans un dossier temporaire, qui reçoit aussi
les artefacts. Le script du modèle factice ne tourne qu'une fois pour le module (fixture
registre_factice).
"""

import importlib.util
import json
import socket
import time
from pathlib import Path

import pandas as pd
import pytest
from mlflow import MlflowClient

from src.registry import Champion, champion as champion_module, load_champion
from src.registry.champion import champion_version
from src.registry.conventions import (
    DEFAULT_MODEL_ALIAS,
    DEFAULT_MODEL_NAME,
    MODEL_ALIAS_ENV,
    MODEL_NAME_ENV,
    TAG_DUMMY,
    TAG_YES,
    TRAIN_EXPERIMENT,
    VERSION_TAG_DECISION_THRESHOLD,
)
from src.training import load_contract

REPO_ROOT = Path(__file__).resolve().parents[2]


def charger_script():
    """Le module scripts/register_dummy_model.py (scripts/ n'est pas un paquet)."""
    chemin = REPO_ROOT / "scripts" / "register_dummy_model.py"
    spec = importlib.util.spec_from_file_location("register_dummy_model", chemin)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def exemple(nom: str) -> dict:
    """Une demande de contracts/examples.json (prudent, moyen ou risque)."""
    return json.loads((REPO_ROOT / "contracts" / "examples.json").read_text(encoding="utf-8"))[nom]


def mlflow_local(mp: pytest.MonkeyPatch, dossier: Path) -> None:
    """MLflow sans serveur : base SQLite et artefacts dans dossier, nom et alias par défaut."""
    mp.chdir(dossier)
    mp.setenv("MLFLOW_TRACKING_URI", f"sqlite:///{(dossier / 'mlflow.db').as_posix()}")
    mp.delenv(MODEL_NAME_ENV, raising=False)
    mp.delenv(MODEL_ALIAS_ENV, raising=False)


@pytest.fixture
def mlflow_vide(tmp_path, monkeypatch) -> Path:
    mlflow_local(monkeypatch, tmp_path)
    return tmp_path


@pytest.fixture(scope="module")
def registre_factice(tmp_path_factory):
    """MLflow local où le script a enregistré le modèle factice, une fois pour le module."""
    dossier = tmp_path_factory.mktemp("registre_factice")
    with pytest.MonkeyPatch.context() as mp:
        mlflow_local(mp, dossier)
        assert charger_script().main() == 0
        yield dossier


def version_sans_artefact(client: MlflowClient, dossier: Path) -> str:
    """Une version enregistrée sans modèle derrière : load_champion() lit ses tags avant de la charger."""
    client.create_registered_model(DEFAULT_MODEL_NAME)
    return str(client.create_model_version(DEFAULT_MODEL_NAME, source=dossier.as_uri()).version)


# Ce que demande l'issue de R1.


def test_sur_un_mlflow_vide_load_champion_renvoie_none(mlflow_vide):
    assert champion_version() is None
    assert load_champion() is None


def test_apres_le_script_load_champion_renvoie_la_version_1_et_son_seuil(registre_factice):
    champion = load_champion()

    assert isinstance(champion, Champion)
    assert champion.name == DEFAULT_MODEL_NAME
    assert champion.version == "1"
    assert champion.decision_threshold == charger_script().DECISION_THRESHOLD
    assert champion.contract_version == load_contract()["version"]


# Le modèle factice.


def test_le_champion_factice_a_la_forme_attendue_par_l_api(registre_factice):
    champion = load_champion()
    contrat = load_contract()

    # Contrôles de src/api/served_model.py (A2) : variables du contrat, classes 0 et 1.
    assert sorted(champion.features) == sorted(f["name"] for f in contrat["features"])
    assert list(champion.model.classes_) == [0, 1]
    # Une demande sans la variable facultative emp_length donne une ligne de probabilités.
    demande = charger_script().model_inputs(pd.DataFrame([{**exemple("moyen"), "emp_length": None}]), contrat)
    assert champion.model.predict_proba(demande[list(champion.features)]).shape == (1, 2)


def test_l_api_accepte_le_champion_factice(registre_factice):
    served_model = pytest.importorskip("src.api.served_model", reason="src/api/served_model.py (A2) absent")
    contrat = load_contract()
    noms = [f["name"] for f in contrat["features"]]
    categorielles = [f["name"] for f in contrat["features"] if f["type"] == "categorical"]

    servi = served_model.adapt_champion(load_champion(), noms, categorielles)

    assert servi.version == "1"
    assert servi.decide(servi.default_probability(exemple("risque"))) == "reject"


def test_le_modele_factice_accepte_l_exemple_prudent_et_refuse_l_exemple_risque(registre_factice):
    # Les exemples de contracts/examples.json servent aux démonstrations de l'interface (P5).
    champion = load_champion()
    contrat = load_contract()
    script = charger_script()
    probas = {
        nom: champion.model.predict_proba(script.model_inputs(pd.DataFrame([exemple(nom)]), contrat))[0, 1]
        for nom in ("prudent", "moyen", "risque")
    }

    assert probas["prudent"] < probas["moyen"] < probas["risque"]
    assert probas["prudent"] < champion.decision_threshold <= probas["risque"]


def test_la_version_et_le_run_du_modele_factice_sont_marques(registre_factice):
    client = MlflowClient()
    version = client.get_model_version(DEFAULT_MODEL_NAME, "1")
    run = client.get_run(version.run_id)

    assert version.tags[TAG_DUMMY] == TAG_YES
    assert run.data.tags[TAG_DUMMY] == TAG_YES
    assert run.info.run_name == "modele-factice"
    assert client.get_experiment(run.info.experiment_id).name == TRAIN_EXPERIMENT


def test_le_script_ne_remplace_pas_un_champion_existant(registre_factice):
    assert charger_script().main() == 0

    versions = MlflowClient().search_model_versions(f"name = '{DEFAULT_MODEL_NAME}'")
    assert [str(v.version) for v in versions] == ["1"]


def test_le_script_refuse_de_tourner_sans_mlflow_tracking_uri(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("MLFLOW_TRACKING_URI", raising=False)

    assert charger_script().main() == 1
    assert list(tmp_path.iterdir()) == []


# Registre incomplet ou serveur absent.


def test_un_modele_sans_alias_n_est_pas_un_champion(mlflow_vide):
    version_sans_artefact(MlflowClient(), mlflow_vide)

    assert load_champion() is None


def test_un_champion_sans_seuil_valide_ne_peut_pas_etre_servi(mlflow_vide):
    client = MlflowClient()
    version = version_sans_artefact(client, mlflow_vide)
    client.set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, version)

    with pytest.raises(ValueError, match="pas de tag decision_threshold"):
        load_champion()
    for valeur in ("abc", "1.5", "-0.1", "nan"):
        client.set_model_version_tag(DEFAULT_MODEL_NAME, version, VERSION_TAG_DECISION_THRESHOLD, valeur)
        with pytest.raises(ValueError, match="decision_threshold"):
            load_champion()


@pytest.mark.parametrize("ecoute", [False, True], ids=["port_ferme", "serveur_muet"])
def test_un_serveur_injoignable_fait_echouer_le_chargement_sans_attendre(monkeypatch, ecoute):
    # Sans ce contrôle, le client MLflow réessaierait pendant environ quatre minutes.
    monkeypatch.setattr(champion_module, "SERVER_TIMEOUT_S", 0.5)
    with socket.socket() as serveur:
        serveur.bind(("127.0.0.1", 0))
        port = serveur.getsockname()[1]
        if ecoute:
            serveur.listen()  # accepte la connexion mais ne répond jamais
        else:
            serveur.close()  # personne n'écoute sur ce port
        monkeypatch.setenv("MLFLOW_TRACKING_URI", f"http://127.0.0.1:{port}")

        debut = time.monotonic()
        with pytest.raises(ConnectionError, match="injoignable"):
            load_champion()
        assert time.monotonic() - debut < 5
