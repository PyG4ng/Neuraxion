"""Forme du contrat C3 : signatures et corps factices de src/registry.

Les tests qui attendent None, NotImplementedError ou 0 décrivent les corps factices : R1 et R2
les remplacent avec ces corps.
"""

import os
import subprocess
import sys
import typing
from pathlib import Path

import pytest

from src.api.schemas import TrainResponse
from src.data.synthetic import make_synthetic_loans
from src.registry import (
    InvalidChampionError,
    TrainResult,
    load_champion,
    log_comparison_result,
    log_comparison_run,
    start_comparison_run,
    train_and_promote,
)
from src.registry.bootstrap import main as bootstrap
from src.training import comparison_tags, run_pipeline

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_train_result_a_les_champs_et_les_types_de_la_reponse_de_post_train():
    # POST /train (A3) renvoie le TrainResult tel quel : même ordre, mêmes noms, mêmes types.
    reponse = [(nom, champ.annotation) for nom, champ in TrainResponse.model_fields.items()]
    assert list(typing.get_type_hints(TrainResult).items()) == reponse


def test_un_champion_inservable_est_une_value_error():
    # L'API (A2) la traite à part : POST /predict répond 503.
    assert issubclass(InvalidChampionError, ValueError)


def test_load_champion_factice_repond_comme_sans_champion():
    assert load_champion() is None


def test_train_and_promote_factice_leve_not_implemented_error():
    with pytest.raises(NotImplementedError):
        train_and_promote("rapide")


def test_les_runs_de_comparaison_factices_levent_not_implemented_error():
    result = run_pipeline(make_synthetic_loans(1000, 42), {"variables": "V2"})
    tags = comparison_tags(axe="pipeline", variante="V2", lot="P3")
    with pytest.raises(NotImplementedError):
        log_comparison_run(result, tags, log_model=False)
    with pytest.raises(NotImplementedError):
        with start_comparison_run(tags):
            pass
    with pytest.raises(NotImplementedError):
        log_comparison_result(result, log_model=False)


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
