"""Forme du contrat C3 : signatures et corps factices de src/registry.

Les tests qui attendent None, NotImplementedError ou 0 décrivent les corps factices : R1 et R2
les remplacent avec ces corps.
"""

import dataclasses
import os
import subprocess
import sys
from pathlib import Path

import pytest

from src.api.schemas import TrainResponse
from src.registry import TrainResult, load_champion, log_comparison_run, train_and_promote
from src.registry.bootstrap import main as bootstrap
from src.training import comparison_tags, run_pipeline

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_train_result_a_exactement_les_champs_de_la_reponse_de_post_train():
    champs = [champ.name for champ in dataclasses.fields(TrainResult)]
    assert champs == list(TrainResponse.model_fields)


def test_load_champion_factice_repond_comme_sans_champion():
    assert load_champion() is None


def test_train_and_promote_factice_leve_not_implemented_error():
    with pytest.raises(NotImplementedError):
        train_and_promote("rapide")


def test_log_comparison_run_prend_le_resultat_et_les_tags_tels_quels():
    result = run_pipeline(preset={"variables": "V2"})
    tags = comparison_tags(axe="pipeline", variante="V2", lot="P3")
    with pytest.raises(NotImplementedError):
        log_comparison_run(result, tags, log_model=False)


def test_bootstrap_factice_laisse_le_demarrage_continuer():
    assert bootstrap() == 0


def test_bootstrap_se_lance_avec_python_m():
    fini = subprocess.run(
        [sys.executable, "-m", "src.registry.bootstrap"],
        cwd=REPO_ROOT,
        env={**os.environ, "PYTHONIOENCODING": "utf-8"},
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
        check=False,
    )
    assert fini.returncode == 0, fini.stderr
    assert "corps factice" in fini.stderr
