"""Fixtures communes aux tests de src/registry."""

from collections.abc import Callable
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]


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
