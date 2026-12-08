"""Un entraînement refusé laisse @champion sur la même version (R3, vérification du §13).

Scénario du module, sur un MLflow local vide et sans PostgreSQL : default est promu (version 1,
sous @champion), puis faible est refusé. L'état du registre est relevé juste avant et juste après
le refus. installer_mlflow et pipeline_sans_base viennent de conftest.py : la ROC-AUC y est
imposée, 0,90 pour default et 0,50 pour faible, sous le seuil du protocole.
"""

import dataclasses

import pytest
from mlflow import MlflowClient

from src.registry import TrainResult, load_champion, train_and_promote
from src.registry.conventions import DEFAULT_MODEL_ALIAS, DEFAULT_MODEL_NAME, TAG_DECISION, TRAIN_EXPERIMENT


@dataclasses.dataclass(frozen=True)
class Registre:
    """Ce que l'API et la soutenance voient du modèle enregistré."""

    aliases: dict[str, str]  # alias -> numéro de version
    versions: dict[str, dict[str, str]]  # numéro de version -> tags de la version

    @classmethod
    def lire(cls) -> "Registre":
        client = MlflowClient()
        modele = client.get_registered_model(DEFAULT_MODEL_NAME)
        versions = client.search_model_versions(f"name = '{DEFAULT_MODEL_NAME}'")
        # MLflow donne les numéros en entiers ici ; le projet les écrit en texte, comme champion_version().
        aliases = {alias: str(version) for alias, version in modele.aliases.items()}
        return cls(aliases=aliases, versions={str(v.version): dict(v.tags) for v in versions})


@dataclasses.dataclass(frozen=True)
class Refus:
    promu: TrainResult  # default, promu avant le refus
    refuse: TrainResult  # faible
    avant: Registre
    apres: Registre


@pytest.fixture(scope="module")
def refus(tmp_path_factory, installer_mlflow, pipeline_sans_base) -> Refus:
    with pytest.MonkeyPatch.context() as mp:
        installer_mlflow(mp, tmp_path_factory.mktemp("refus"))
        pipeline_sans_base(mp)
        promu = train_and_promote("default")
        avant = Registre.lire()
        refuse = train_and_promote("faible")
        yield Refus(promu, refuse, avant, Registre.lire())


def test_le_refus_laisse_champion_sur_la_meme_version(refus):
    assert refus.promu.model_version == "1"
    assert refus.avant.aliases == {DEFAULT_MODEL_ALIAS: "1"}
    assert refus.apres.aliases == refus.avant.aliases


def test_le_refus_ne_cree_aucune_version_et_ne_touche_pas_aux_tags(refus):
    assert list(refus.avant.versions) == ["1"]
    assert refus.apres.versions == refus.avant.versions


def test_le_resultat_du_refus_est_celui_de_post_train(refus):
    resultat = refus.refuse

    assert resultat.metric_value < resultat.promotion_threshold
    assert (resultat.status, resultat.promoted, resultat.model_version) == ("rejected", False, None)


def test_le_run_refuse_est_garde_dans_credit_train(refus):
    client = MlflowClient()
    run = client.get_run(refus.refuse.run_id)

    assert client.get_experiment(run.info.experiment_id).name == TRAIN_EXPERIMENT
    assert run.info.status == "FINISHED"
    assert run.data.tags[TAG_DECISION] == "rejected"
    assert run.data.metrics[refus.refuse.metric_name] == refus.refuse.metric_value


def test_l_api_recharge_le_meme_champion_apres_le_refus(refus):
    # Après POST /train, l'API recharge le champion : elle doit retrouver la version 1 et son seuil.
    champion = load_champion()

    assert champion.version == "1"
    assert champion.decision_threshold == refus.promu.decision_threshold
