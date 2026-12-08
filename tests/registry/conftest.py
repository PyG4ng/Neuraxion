"""Fixtures communes aux tests de src/registry."""

from collections.abc import Callable
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]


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
