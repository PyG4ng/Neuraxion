"""Les noms MLflow du code, de .env.example et de docs/conventions_mlflow.md concordent (C3)."""

from pathlib import Path
from typing import get_args

from src.api.schemas import TrainResponse
from src.registry import conventions

REPO_ROOT = Path(__file__).resolve().parents[2]
DOC = REPO_ROOT / "docs" / "conventions_mlflow.md"


def _read_env_file(name: str) -> dict[str, str]:
    """Variables d'un fichier d'exemple de la racine du dépôt, sans les commentaires."""
    values = {}
    for line in (REPO_ROOT / name).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            key, _, value = line.partition("=")
            values[key.strip()] = value.strip()
    return values


def test_les_valeurs_par_defaut_sont_celles_de_env_example():
    env = _read_env_file(".env.example")
    assert env[conventions.MODEL_NAME_ENV] == conventions.DEFAULT_MODEL_NAME
    assert env[conventions.MODEL_ALIAS_ENV] == conventions.DEFAULT_MODEL_ALIAS


def test_le_nom_et_l_alias_se_lisent_dans_l_environnement(monkeypatch):
    monkeypatch.setenv(conventions.MODEL_NAME_ENV, "autre-modele")
    monkeypatch.setenv(conventions.MODEL_ALIAS_ENV, "autre-alias")
    assert conventions.model_name() == "autre-modele"
    assert conventions.model_alias() == "autre-alias"


def test_une_variable_absente_ou_vide_donne_la_valeur_de_env_example(monkeypatch):
    monkeypatch.delenv(conventions.MODEL_NAME_ENV, raising=False)
    monkeypatch.setenv(conventions.MODEL_ALIAS_ENV, "")
    assert conventions.model_name() == "credit-default"
    assert conventions.model_alias() == "champion"


def test_les_valeurs_du_tag_decision_sont_les_statuts_de_post_train():
    statuts = get_args(TrainResponse.model_fields["status"].annotation)
    assert set(statuts) == {conventions.DECISION_PROMOTED, conventions.DECISION_REJECTED}


def test_le_document_reprend_les_noms_du_code_et_des_fichiers_d_exemple():
    doc = DOC.read_text(encoding="utf-8")
    noms = [
        _read_env_file(".env.example")["MLFLOW_TRACKING_URI"],
        _read_env_file(".env.experiment.example")["MLFLOW_TRACKING_URI"],
        conventions.MODEL_NAME_ENV,
        conventions.MODEL_ALIAS_ENV,
        conventions.DEFAULT_MODEL_NAME,
        conventions.DEFAULT_MODEL_ALIAS,
        conventions.TRAIN_EXPERIMENT,
        conventions.EXPLORATION_EXPERIMENT,
        conventions.TAG_DECISION,
        conventions.TAG_PROTOCOL,
        conventions.DECISION_PROMOTED,
        conventions.DECISION_REJECTED,
        f"{conventions.TAG_FINAL_CHOICE}={conventions.TAG_YES}",
        f"{conventions.TAG_DUMMY}={conventions.TAG_YES}",
        conventions.VERSION_TAG_DECISION_THRESHOLD,
        conventions.VERSION_TAG_ROC_AUC,
        conventions.VERSION_TAG_CONTRACT,
        f"{conventions.MODEL_ARTIFACT_PATH}/",
        f"{conventions.CONTRACT_ARTIFACT_PATH}/features.yaml",
        f"{conventions.CONFIG_ARTIFACT_PATH}/training.yaml",
        conventions.train_run_name("<preset>"),
        conventions.comparison_run_name("<axe>", "<variante>"),
    ]
    absents = [nom for nom in noms if f"`{nom}`" not in doc]
    assert not absents, f"Noms absents de docs/conventions_mlflow.md : {', '.join(absents)}"
