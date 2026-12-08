"""Tests de python -m src.registry.bootstrap (R2) : le premier entraînement au démarrage du backend.

Les fixtures mlflow_vide et pipeline_sans_base viennent de conftest.py.
"""

import logging
import runpy
import socket
import sys

import pytest

from mlflow import MlflowClient

from src.registry import bootstrap, promotion
from src.registry.champion import champion_version
from src.registry.conventions import DEFAULT_MODEL_ALIAS, DEFAULT_MODEL_NAME


def test_sans_champion_bootstrap_entraine_default_et_le_promeut(mlflow_vide, monkeypatch, pipeline_sans_base):
    entraines = pipeline_sans_base(monkeypatch)

    assert bootstrap.main() == 0
    assert [r.preset for r in entraines] == ["default"]
    assert champion_version() == "1"


def test_avec_un_champion_bootstrap_n_entraine_rien(mlflow_vide, monkeypatch, pipeline_sans_base):
    client = MlflowClient()
    client.create_registered_model(DEFAULT_MODEL_NAME)
    version = str(client.create_model_version(DEFAULT_MODEL_NAME, source=mlflow_vide.as_uri()).version)
    client.set_registered_model_alias(DEFAULT_MODEL_NAME, DEFAULT_MODEL_ALIAS, version)
    entraines = pipeline_sans_base(monkeypatch)

    assert bootstrap.main() == 0
    assert entraines == []
    assert champion_version() == version


def test_un_premier_modele_refuse_laisse_l_api_demarrer_sans_modele(
    mlflow_vide, monkeypatch, pipeline_sans_base, caplog
):
    pipeline_sans_base(monkeypatch, {"default": 0.50})  # sous le seuil de promotion

    assert bootstrap.main() == 0
    assert champion_version() is None
    assert "503" in caplog.text


def test_un_entrainement_qui_echoue_arrete_le_demarrage(mlflow_vide, monkeypatch, caplog):
    def panne(**_):
        raise RuntimeError("table d'entraînement vide")

    monkeypatch.setattr(promotion, "run_pipeline", panne)

    assert bootstrap.main() == 1
    assert "table d'entraînement vide" in caplog.text


def test_sans_mlflow_tracking_uri_bootstrap_s_arrete_sans_rien_ecrire(tmp_path, monkeypatch, pipeline_sans_base):
    # Sans adresse, MLflow écrirait dans un mlflow.db du dossier courant.
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("MLFLOW_TRACKING_URI", raising=False)
    entraines = pipeline_sans_base(monkeypatch)

    assert bootstrap.main() == 1
    assert entraines == []
    assert list(tmp_path.iterdir()) == []


def test_python_m_bootstrap_s_arrete_si_mlflow_est_injoignable(tmp_path, monkeypatch, caplog):
    with socket.socket() as serveur:
        serveur.bind(("127.0.0.1", 0))
        port = serveur.getsockname()[1]
    # Le port est maintenant fermé : personne n'y écoute.
    monkeypatch.setenv("MLFLOW_TRACKING_URI", f"http://127.0.0.1:{port}")
    monkeypatch.chdir(tmp_path)
    # runpy.run_module fait ce que fait python -m, sans relancer Python ni réimporter MLflow
    # (une dizaine de secondes). Comme avec python -m, le module ne doit pas être déjà importé.
    monkeypatch.delitem(sys.modules, "src.registry.bootstrap", raising=False)

    with caplog.at_level(logging.ERROR), pytest.raises(SystemExit) as sortie:
        runpy.run_module("src.registry.bootstrap", run_name="__main__", alter_sys=True)

    assert sortie.value.code == 1
    assert "injoignable" in caplog.text
    assert list(tmp_path.iterdir()) == []
