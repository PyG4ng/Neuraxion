"""Tests des runs de comparaison et de serving_example() (R2), sur un MLflow local.

Le résultat comparé est la variante V2 du notebook pipeline, entraînée sur des prêts factices.
La fixture mlflow_vide vient de conftest.py.
"""

import math

import mlflow
import numpy as np
import pandas as pd
import pytest
from mlflow import MlflowClient
from mlflow.utils.mlflow_tags import MLFLOW_RUN_NOTE

from src.data.synthetic import make_synthetic_loans
from src.registry import log_comparison_result, log_comparison_run, start_comparison_run
from src.registry.conventions import EXPLORATION_EXPERIMENT
from src.registry.tracking import serving_example
from src.training import METRIC_KEYS, comparison_tags, run_pipeline


@pytest.fixture(scope="module")
def resultat():
    """Résultat de run_pipeline() pour la variante V2, comme dans un notebook de comparaison."""
    return run_pipeline(make_synthetic_loans(1000, 42), {"variables": "V2"})


def modeles_du_run(run_id: str) -> list:
    """Modèles enregistrés par un run : MLflow 3 les range à part, pas dans les artefacts du run."""
    run = MlflowClient().get_run(run_id)
    return mlflow.search_logged_models(
        experiment_ids=[run.info.experiment_id],
        filter_string=f"source_run_id = '{run_id}'",
        output_format="list",
    )


def test_le_run_de_comparaison_va_dans_credit_exploration_avec_ses_tags(mlflow_vide, resultat):
    tags = comparison_tags(axe="pipeline", variante="V2", lot="P3")
    client = MlflowClient()

    run = client.get_run(log_comparison_run(resultat, tags))

    assert client.get_experiment(run.info.experiment_id).name == EXPLORATION_EXPERIMENT
    assert run.info.run_name == "pipeline-V2"
    assert tags.items() <= run.data.tags.items()
    assert run.data.params == {cle: str(valeur) for cle, valeur in resultat.params.items()}
    assert set(run.data.metrics) == {*METRIC_KEYS, "duration_s"}
    # Sans log_model=True, le modèle n'est pas enregistré.
    assert modeles_du_run(run.info.run_id) == []


def test_un_entrainement_dans_le_bloc_donne_un_run_termine(mlflow_vide, resultat):
    tags = comparison_tags(axe="pipeline", variante="V2", lot="P3")

    with start_comparison_run(tags) as actif:
        log_comparison_result(resultat)

    run = MlflowClient().get_run(actif.info.run_id)
    assert run.info.status == "FINISHED"
    assert run.info.run_name == "pipeline-V2"
    assert set(run.data.metrics) == {*METRIC_KEYS, "duration_s"}


def test_une_variante_qui_echoue_garde_son_run_marque_failed(mlflow_vide):
    tags = comparison_tags(axe="modele", variante="hgb", lot="P3")

    with pytest.raises(MemoryError, match="pas assez de mémoire"):
        with start_comparison_run(tags):
            raise MemoryError("pas assez de mémoire pour 1,3 million de prêts")

    # La synthèse retrouve les échecs avec le filtre de MLflow, et lit leur cause dans la description.
    [run] = mlflow.search_runs(
        experiment_names=[EXPLORATION_EXPERIMENT], filter_string="attributes.status = 'FAILED'", output_format="list"
    )
    assert run.info.run_name == "modele-hgb"
    assert tags.items() <= run.data.tags.items()
    assert run.data.tags[MLFLOW_RUN_NOTE] == "Échec : MemoryError : pas assez de mémoire pour 1,3 million de prêts"
    assert mlflow.active_run() is None


def test_log_comparison_result_refuse_de_tourner_hors_d_un_run(mlflow_vide, resultat):
    with pytest.raises(RuntimeError, match="start_comparison_run"):
        log_comparison_result(resultat)

    assert MlflowClient().get_experiment_by_name(EXPLORATION_EXPERIMENT) is None


def test_log_model_enregistre_aussi_le_modele(mlflow_vide, resultat):
    tags = comparison_tags(axe="synthese", variante="V2", lot="P3")

    [modele] = modeles_du_run(log_comparison_run(resultat, tags, log_model=True))

    exemple = serving_example(resultat.input_example)
    recharge = mlflow.sklearn.load_model(modele.model_uri)
    assert recharge.predict_proba(exemple).shape == (len(exemple), 2)


def test_des_tags_sans_axe_ni_variante_sont_refuses_avant_tout_run(mlflow_vide, resultat):
    with pytest.raises(ValueError, match="axe, variante"):
        log_comparison_run(resultat, {"lot": "P3"})

    assert MlflowClient().get_experiment_by_name(EXPLORATION_EXPERIMENT) is None


def test_serving_example_type_les_colonnes_comme_l_api():
    # Comme ServedChampion.frame() (A2) : nombres en float64, texte en object, manquant en NaN.
    exemple = pd.DataFrame(
        {
            "loan_amnt": pd.array([10_000, None], dtype="Int64"),
            "annual_inc": [55_000.0, np.nan],
            "home_ownership": ["RENT", None],
        }
    )

    type_api = serving_example(exemple)

    assert type_api.dtypes.to_dict() == {
        "loan_amnt": np.dtype("float64"),
        "annual_inc": np.dtype("float64"),
        "home_ownership": np.dtype(object),
    }
    assert math.isnan(type_api.loc[1, "loan_amnt"])
    assert math.isnan(type_api.loc[1, "home_ownership"])
