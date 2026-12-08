"""Fixtures des tests de src/registry : un MLflow local, des entraînements sans PostgreSQL, et les
fichiers d'exemple de l'environnement.

Le MLflow local est une base SQLite dans un dossier temporaire, qui reçoit aussi les artefacts.
Ni serveur, ni réseau. MLflow met quelques secondes à créer une base, le temps de ses migrations :
la base vierge est donc créée une fois par session, puis copiée dans le dossier de chaque test.
"""

import dataclasses
import shutil
from collections.abc import Callable, Mapping
from pathlib import Path

import pytest
from mlflow import MlflowClient

from src import training
from src.data.synthetic import make_synthetic_loans
from src.registry import promotion
from src.registry.conventions import MODEL_ALIAS_ENV, MODEL_NAME_ENV

REPO_ROOT = Path(__file__).resolve().parents[2]

# Entraînements des tests : nombre de prêts factices, et ROC-AUC imposées comme dans le corps
# factice de C2. Le seuil de promotion de config/training.yaml (0,65) est entre les deux.
N_PRETS = 1000
ROC_AUC_FAIBLE = 0.50
ROC_AUC_AUTRES = 0.90


@pytest.fixture(scope="session")
def base_mlflow_vierge(tmp_path_factory) -> Path:
    """Base MLflow vierge, créée une fois pour toute la session."""
    dossier = tmp_path_factory.mktemp("base_mlflow_vierge")
    with pytest.MonkeyPatch.context() as mp:
        mp.chdir(dossier)  # les artefacts de l'expérience Default restent dans ce dossier
        MlflowClient(tracking_uri=f"sqlite:///{(dossier / 'mlflow.db').as_posix()}").search_experiments()
    return dossier / "mlflow.db"


@pytest.fixture(scope="session")
def installer_mlflow(base_mlflow_vierge) -> Callable[[pytest.MonkeyPatch, Path], Path]:
    """Fonction qui installe un MLflow local vide dans un dossier, pour un test ou une fixture de module.

    Elle copie la base vierge, se place dans le dossier (les artefacts y sont écrits) et remet le nom
    et l'alias du modèle à leur valeur par défaut. mp annule tout à la fin du test ou du module.
    """

    def installer(mp: pytest.MonkeyPatch, dossier: Path) -> Path:
        shutil.copy(base_mlflow_vierge, dossier / "mlflow.db")
        mp.chdir(dossier)
        mp.setenv("MLFLOW_TRACKING_URI", f"sqlite:///{(dossier / 'mlflow.db').as_posix()}")
        mp.delenv(MODEL_NAME_ENV, raising=False)
        mp.delenv(MODEL_ALIAS_ENV, raising=False)
        return dossier

    return installer


@pytest.fixture
def mlflow_vide(tmp_path, monkeypatch, installer_mlflow) -> Path:
    """MLflow local vide, pour un seul test."""
    return installer_mlflow(monkeypatch, tmp_path)


@pytest.fixture(scope="session")
def pipeline_sans_base() -> Callable[..., list[training.PipelineResult]]:
    """Fonction qui fait tourner train_and_promote() sans PostgreSQL, avec une ROC-AUC imposée.

    run_pipeline() reçoit N_PRETS prêts de make_synthetic_loans() au lieu de lire la table
    d'entraînement. Sa ROC-AUC est ensuite remplacée : ROC_AUC_FAIBLE pour faible, ROC_AUC_AUTRES
    pour les autres préréglages, sauf valeur donnée dans roc_auc. La décision de promotion ne
    dépend donc pas du modèle entraîné. La fonction renvoie la liste des résultats de
    run_pipeline(), remplie au fil des entraînements. mp annule le remplacement à la fin du test
    ou du module.
    """

    def brancher(
        mp: pytest.MonkeyPatch, roc_auc: Mapping[str, float] | None = None
    ) -> list[training.PipelineResult]:
        imposees = dict(roc_auc or {})
        resultats: list[training.PipelineResult] = []

        def run_pipeline_sans_base(preset="default", *, cfg=None):
            cfg = training.load_config() if cfg is None else cfg
            result = training.run_pipeline(make_synthetic_loans(N_PRETS, cfg["seed"]), preset, cfg=cfg)
            valeur = imposees.get(preset, ROC_AUC_FAIBLE if preset == "faible" else ROC_AUC_AUTRES)
            metrics = {**result.metrics, result.metric_name: valeur}
            resultats.append(dataclasses.replace(result, metric_value=valeur, metrics=metrics))
            return resultats[-1]

        mp.setattr(promotion, "run_pipeline", run_pipeline_sans_base)
        return resultats

    return brancher


@pytest.fixture(scope="session", autouse=True)
def registre_mlflow_isole():
    """Le registre MLflow des tests est celui de MLFLOW_TRACKING_URI, jamais un autre.

    Le projet n'utilise pas MLFLOW_REGISTRY_URI : le registre est celui du serveur de suivi. Si la
    variable était dans l'environnement (pointée sur le registre de démo, par exemple), les tests
    y créeraient des versions et déplaceraient le vrai @champion. Sans elle, MLflow prend le
    registre de MLFLOW_TRACKING_URI, que les tests remplacent par une base temporaire. La fixture
    est de session, pour couvrir aussi les fixtures de module et les scripts lancés à part.
    """
    with pytest.MonkeyPatch.context() as mp:
        mp.delenv("MLFLOW_REGISTRY_URI", raising=False)
        yield


@pytest.fixture(scope="session")
def read_env_file() -> Callable[[str], dict[str, str]]:
    """Lit un fichier d'exemple de la racine du dépôt (.env.example…) : ses variables, sans les commentaires."""

    def read(name: str) -> dict[str, str]:
        values = {}
        for line in (REPO_ROOT / name).read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#"):
                key, _, value = line.partition("=")
                values[key.strip()] = value.strip()
        return values

    return read
