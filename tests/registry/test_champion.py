"""Tests de load_champion() et du modèle factice (R1), sans réseau extérieur.

Les MLflow locaux viennent de tests/registry/conftest.py. Le script du modèle factice tourne en
entier une fois pour le module (fixture registre_factice). Les tests d'un serveur absent ou en
panne ouvrent un port sur 127.0.0.1.
"""

import http.server
import importlib.util
import json
import logging
import socket
import threading
import time
from pathlib import Path

import mlflow
import numpy as np
import pandas as pd
import pytest
from mlflow import MlflowClient
from mlflow.environment_variables import MLFLOW_HTTP_REQUEST_MAX_RETRIES, MLFLOW_HTTP_REQUEST_TIMEOUT
from mlflow.exceptions import MlflowException
from sklearn.linear_model import LogisticRegression

from src.registry import (
    Champion,
    InvalidChampionError,
    UnreadableChampionMetricError,
    champion as champion_module,
    load_champion,
)
from src.registry.champion import ChampionMetric, champion_metric, champion_version
from src.registry.conventions import (
    DEFAULT_MODEL_ALIAS,
    DEFAULT_MODEL_NAME,
    MODEL_ARTIFACT_PATH,
    TAG_DUMMY,
    TAG_YES,
    TRAIN_EXPERIMENT,
    VERSION_TAG_DECISION_THRESHOLD,
    VERSION_TAG_ROC_AUC,
)
from src.training import load_config, load_contract

REPO_ROOT = Path(__file__).resolve().parents[2]
# Assez de prêts pour que le modèle factice apprenne, assez peu pour un test rapide.
N_PRETS_RAPIDE = 2_000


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


@pytest.fixture(scope="module")
def registre_factice(tmp_path_factory, installer_mlflow):
    """MLflow local où le script a enregistré le modèle factice, une fois pour le module."""
    with pytest.MonkeyPatch.context() as mp:
        dossier = installer_mlflow(mp, tmp_path_factory.mktemp("registre_factice"))
        assert charger_script().main() == 0
        yield dossier


def version_sans_artefact(client: MlflowClient, dossier: Path) -> str:
    """Une version enregistrée sans modèle derrière : load_champion() lit ses tags avant de la charger."""
    client.create_registered_model(DEFAULT_MODEL_NAME)
    return str(client.create_model_version(DEFAULT_MODEL_NAME, source=dossier.as_uri()).version)


def port_libre() -> int:
    """Un port de 127.0.0.1 où personne n'écoute."""
    with socket.socket() as sonde:
        sonde.bind(("127.0.0.1", 0))
        return sonde.getsockname()[1]


class BaseEnPanne(http.server.BaseHTTPRequestHandler):
    """Serveur MLflow dont la base est en panne : /health répond 200, tout autre appel 500."""

    def do_GET(self):
        self.send_response(200 if self.path == "/health" else 500)
        self.send_header("Content-Length", "0")
        self.end_headers()

    do_POST = do_GET

    def log_message(self, format, *args):
        """Pas de ligne par requête dans la sortie des tests."""


@pytest.fixture
def serveur_base_en_panne(monkeypatch):
    serveur = http.server.ThreadingHTTPServer(("127.0.0.1", 0), BaseEnPanne)
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    monkeypatch.setenv("MLFLOW_TRACKING_URI", f"http://127.0.0.1:{serveur.server_port}")
    yield
    serveur.shutdown()
    serveur.server_close()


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


def test_load_champion_suit_l_alias_quand_il_passe_sur_une_version_2(mlflow_vide, monkeypatch):
    script = charger_script()
    monkeypatch.setattr(script, "N_LOANS", N_PRETS_RAPIDE)
    contrat, cfg = load_contract(), load_config()
    modele, entrees = script.build_dummy_model(contrat, cfg)
    client = MlflowClient()
    v1 = script.register(modele, entrees, contrat, cfg["seed"])
    client.set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, v1)
    monkeypatch.setattr(script, "DECISION_THRESHOLD", 0.27)
    v2 = script.register(modele, entrees, contrat, cfg["seed"])

    avant = load_champion()
    client.set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, v2)
    apres = load_champion()

    assert (avant.version, avant.decision_threshold) == ("1", 0.5)
    assert (apres.version, apres.decision_threshold) == ("2", 0.27)


# Le modèle factice.


def test_le_champion_factice_a_la_forme_attendue_par_l_api(registre_factice):
    champion = load_champion()
    contrat = load_contract()

    # Contrôles de src/api/served_model.py (A2) : variables du contrat dans leur ordre, classes 0 et 1.
    assert champion.features == tuple(f["name"] for f in contrat["features"])
    assert list(champion.model.classes_) == [0, 1]
    # Une demande sans l'une des variables facultatives donne une ligne de probabilités.
    facultative = next(f["name"] for f in contrat["features"] if not f.get("required", True))
    demande = charger_script().model_inputs(pd.DataFrame([{**exemple("moyen"), facultative: None}]), contrat)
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
    # La version n'est créée qu'une fois le run fermé.
    assert run.info.status == "FINISHED"
    assert version.creation_timestamp >= run.info.end_time


def test_le_script_ne_remplace_pas_un_champion_existant(registre_factice):
    assert charger_script().main() == 0

    versions = MlflowClient().search_model_versions(f"name = '{DEFAULT_MODEL_NAME}'")
    assert [str(v.version) for v in versions] == ["1"]
    assert champion_version() == "1"


def test_un_champion_promu_pendant_l_entrainement_garde_l_alias(mlflow_vide, monkeypatch):
    script = charger_script()
    monkeypatch.setattr(script, "N_LOANS", N_PRETS_RAPIDE)
    client = MlflowClient()
    entrainer = script.build_dummy_model

    def entrainer_pendant_une_promotion(contrat, cfg):
        resultat = entrainer(contrat, cfg)
        # POST /train promeut un vrai modèle pendant que le script entraîne le sien.
        promu = version_sans_artefact(client, mlflow_vide)
        client.set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, promu)
        return resultat

    monkeypatch.setattr(script, "build_dummy_model", entrainer_pendant_une_promotion)

    assert script.main() == 0
    assert champion_version() == "1"
    factice = client.get_model_version(DEFAULT_MODEL_NAME, "2")
    assert factice.tags[TAG_DUMMY] == TAG_YES
    assert factice.aliases == []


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

    with pytest.raises(InvalidChampionError, match="pas de tag decision_threshold"):
        load_champion()
    for valeur in ("abc", "1.5", "-0.1", "nan"):
        client.set_model_version_tag(DEFAULT_MODEL_NAME, version, VERSION_TAG_DECISION_THRESHOLD, valeur)
        with pytest.raises(InvalidChampionError, match="decision_threshold"):
            load_champion()


# La ROC-AUC du champion, que train_and_promote() doit battre.


def test_sans_champion_champion_metric_renvoie_none(mlflow_vide):
    assert champion_metric() is None
    version_sans_artefact(MlflowClient(), mlflow_vide)  # une version sans alias n'est pas un champion
    assert champion_metric() is None


def test_champion_metric_lit_le_tag_roc_auc_val_de_la_version_du_champion(mlflow_vide):
    client = MlflowClient()
    version = version_sans_artefact(client, mlflow_vide)
    client.set_model_version_tag(DEFAULT_MODEL_NAME, version, VERSION_TAG_ROC_AUC, "0.6690058855619985")
    client.set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, version)

    assert champion_metric() == ChampionMetric(version="1", value=0.6690058855619985)


@pytest.mark.parametrize("valeur", [None, "", "abc", "0,6690", "nan", "1.5", "-0.1"])
def test_un_vrai_champion_sans_roc_auc_val_lisible_arrete_tout_avec_une_erreur_claire(mlflow_vide, caplog, valeur):
    # Sans ROC-AUC à battre, laisser le seuil seul décider remplacerait ce champion par n'importe
    # quel modèle qui l'atteint : l'erreur est levée, et écrite dans les logs avec la version.
    client = MlflowClient()
    version = version_sans_artefact(client, mlflow_vide)
    if valeur is not None:
        client.set_model_version_tag(DEFAULT_MODEL_NAME, version, VERSION_TAG_ROC_AUC, valeur)
    client.set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, version)

    with caplog.at_level(logging.ERROR, logger=champion_module.__name__):
        with pytest.raises(UnreadableChampionMetricError, match="roc_auc_val") as erreur:
            champion_metric()
    assert isinstance(erreur.value, ValueError)
    assert f"{DEFAULT_MODEL_NAME} version 1" in str(erreur.value)
    assert repr(valeur) in str(erreur.value)
    assert str(erreur.value) in caplog.text


@pytest.mark.parametrize("valeur", [None, "abc"])
def test_le_modele_factice_sans_roc_auc_val_lisible_n_a_que_le_seuil_a_passer(mlflow_vide, caplog, valeur):
    client = MlflowClient()
    version = version_sans_artefact(client, mlflow_vide)
    client.set_model_version_tag(DEFAULT_MODEL_NAME, version, TAG_DUMMY, TAG_YES)
    if valeur is not None:
        client.set_model_version_tag(DEFAULT_MODEL_NAME, version, VERSION_TAG_ROC_AUC, valeur)
    client.set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, version)

    with caplog.at_level(logging.WARNING, logger=champion_module.__name__):
        assert champion_metric() == ChampionMetric(version="1", value=None)
    assert "modèle factice" in caplog.text


def test_un_tag_factice_autre_que_oui_ne_donne_pas_le_repli(mlflow_vide):
    client = MlflowClient()
    version = version_sans_artefact(client, mlflow_vide)
    client.set_model_version_tag(DEFAULT_MODEL_NAME, version, TAG_DUMMY, "non")
    client.set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, version)

    with pytest.raises(UnreadableChampionMetricError):
        champion_metric()


def test_le_champion_factice_n_a_pas_de_roc_auc_a_battre(registre_factice):
    # Sans tag roc_auc_val, seul le seuil décide : le premier modèle qui l'atteint le remplace.
    assert champion_metric() == ChampionMetric(version="1", value=None)


def test_un_champion_qui_ne_donne_pas_ses_variables_ne_peut_pas_etre_servi(mlflow_vide):
    # Entraîné sur un tableau numpy, le modèle n'a pas de feature_names_in_.
    modele = LogisticRegression().fit(np.array([[0.0], [1.0], [2.0], [3.0]]), [0, 0, 1, 1])
    mlflow.set_experiment(TRAIN_EXPERIMENT)
    with mlflow.start_run():
        info = mlflow.sklearn.log_model(
            modele,
            name=MODEL_ARTIFACT_PATH,
            pip_requirements=mlflow.sklearn.get_default_pip_requirements(include_skops=True),
        )
    version = mlflow.register_model(info.model_uri, DEFAULT_MODEL_NAME, tags={VERSION_TAG_DECISION_THRESHOLD: "0.5"})
    MlflowClient().set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, str(version.version))

    with pytest.raises(InvalidChampionError, match="feature_names_in_"):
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


def test_l_erreur_de_connexion_ne_montre_pas_le_mot_de_passe_de_l_adresse(monkeypatch):
    monkeypatch.setattr(champion_module, "SERVER_TIMEOUT_S", 0.5)
    port = port_libre()
    monkeypatch.setenv("MLFLOW_TRACKING_URI", f"http://neuraxion:mot-de-passe@127.0.0.1:{port}")

    with pytest.raises(ConnectionError) as erreur:
        load_champion()
    assert str(erreur.value).startswith(f"Serveur MLflow injoignable à http://127.0.0.1:{port} :")
    assert "mot-de-passe" not in str(erreur.value)


def test_une_base_mlflow_en_panne_fait_echouer_le_chargement_en_quelques_secondes(
    serveur_base_en_panne, monkeypatch, read_env_file
):
    # Réglages du client MLflow du backend. Avec ceux de MLflow par défaut, il faut environ quatre minutes.
    env = read_env_file(".env.example")
    for variable in (MLFLOW_HTTP_REQUEST_MAX_RETRIES, MLFLOW_HTTP_REQUEST_TIMEOUT):
        monkeypatch.setenv(variable.name, env[variable.name])

    debut = time.monotonic()
    with pytest.raises(MlflowException, match="error code 500"):
        load_champion()
    assert time.monotonic() - debut < 10
