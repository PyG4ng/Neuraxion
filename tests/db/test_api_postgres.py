"""Tâche A4 : vérifications 3 et 4 du §13 sur l'application complète et un vrai PostgreSQL.

- §13 n° 3 : POST /predict avec une entrée valide, puis une entrée invalide ;
- §13 n° 4 et critère I : une prédiction réussie est retrouvable dans PostgreSQL avec la
  version du modèle, y compris après une promotion par POST /train ;
- POST /train sans clé, avec une mauvaise clé, ou sans TRAIN_API_KEY sur le serveur : refusé,
  sans entraînement, sans rechargement et sans ligne en base.

Les mêmes comportements sont testés sans base dans tests/api (test_predict.py, test_train.py).
Base, schéma temporaire et faux @champion : voir conftest.py. Sautés sans POSTGRES_*.
"""

import json
import re

import pytest
import yaml
from fastapi.testclient import TestClient

from src.api import main, schemas, train

KEY = "cle-a4-de-test-7Hq2"
PROMOTED = schemas.TrainResponse.model_config["json_schema_extra"]["examples"][0]
DOCUMENTED_QUERY = re.search(
    r"Pour retrouver une inférence et la version du modèle :\s*```sql\s*(.*?)```",
    (main.ROOT / "docs" / "api.md").read_text(encoding="utf-8"),
    re.S,
).group(1)


class FakeTrainer:
    """Fausse train_and_promote (R2) : promeut la version 4 dans le faux registre."""

    def __init__(self, registry):
        self.registry, self.presets = registry, []

    def __call__(self, preset):
        self.presets.append(preset)
        self.registry.serve(version="4", threshold=0.6)
        return {**PROMOTED, "model_version": "4"}


@pytest.fixture
def trainer(registry, monkeypatch):
    monkeypatch.setenv("TRAIN_API_KEY", KEY)
    return FakeTrainer(registry)


@pytest.fixture
def client(make_app, registry, trainer):
    registry.serve(version="3", threshold=0.4)
    app = make_app()
    app.dependency_overrides[train.get_train_and_promote] = lambda: trainer
    with TestClient(app) as test_client:
        yield test_client


def documented_query(database) -> list[tuple]:
    with database.connect() as conn:
        return conn.execute(DOCUMENTED_QUERY).fetchall()


def test_valid_then_invalid_request_and_the_documented_query(client, database, valid_request):
    response = client.post("/predict", json=valid_request)
    assert response.status_code == 200, response.text
    body = schemas.PredictResponse.model_validate(response.json())
    refused = client.post("/predict", json={**valid_request, "loan_amnt": 999})
    assert refused.status_code == 422
    assert refused.json()["code"] == "VALIDATION_ERROR"
    assert refused.json()["errors"][0]["field"] == "loan_amnt"
    # La requête SQL de docs/api.md retrouve la prédiction, avec la version du modèle ; l'entrée
    # refusée n'a laissé aucune ligne.
    ((found_id, created_at, prediction, decision, version),) = documented_query(database)
    assert (found_id, created_at) == (body.inference_id, body.created_at)
    assert (prediction, decision, version) == (pytest.approx(0.42), "reject", "3")
    assert body.model_version == "3"


def test_the_recorded_version_follows_a_promotion(client, database, trainer, valid_request):
    before = client.post("/predict", json=valid_request).json()
    promoted = client.post("/train", headers={"X-API-Key": KEY}, json={"preset": "rapide"})
    assert promoted.status_code == 200, promoted.text
    assert promoted.json()["model_version"] == "4"
    after = client.post("/predict", json=valid_request).json()
    assert (before["model_version"], after["model_version"]) == ("3", "4")
    assert (after["decision_threshold"], after["decision"]) == (0.6, "approve")
    assert client.get("/health").json()["model"]["version"] == "4"
    assert trainer.presets == ["rapide"]
    rows = {str(row["id"]): row for row in database.rows()}
    assert rows[before["inference_id"]]["model_version"] == "3"
    assert rows[after["inference_id"]]["model_version"] == "4"
    assert (rows[after["inference_id"]]["decision_threshold"], rows[after["inference_id"]]["decision"]) == (
        0.6,
        "approve",
    )
    assert [version for (*_, version) in documented_query(database)] == ["4", "3"]


@pytest.mark.parametrize(
    ("headers", "status", "code"),
    [({}, 401, "UNAUTHORIZED"), ({"X-API-Key": "mauvaise-cle"}, 403, "FORBIDDEN")],
    ids=["sans-cle", "mauvaise-cle"],
)
def test_train_without_key_or_with_a_wrong_key_changes_nothing(
    client, database, registry, trainer, valid_request, headers, status, code
):
    response = client.post("/train", headers=headers, json={"preset": "rapide"})
    assert response.status_code == status
    assert response.json()["code"] == code
    assert KEY not in response.text
    assert trainer.presets == []
    assert registry.loads == 1  # seul le chargement du démarrage
    assert database.rows() == []
    served = client.post("/predict", json=valid_request).json()
    assert served["model_version"] == "3"
    assert [row["model_version"] for row in database.rows()] == ["3"]


@pytest.mark.parametrize("server_value", [None, "", "   "], ids=["absente", "vide", "espaces"])
def test_train_stays_closed_when_the_server_key_is_not_configured(
    client, database, registry, trainer, valid_request, monkeypatch, server_value
):
    if server_value is None:
        monkeypatch.delenv("TRAIN_API_KEY")
    else:
        monkeypatch.setenv("TRAIN_API_KEY", server_value)
    response = client.post("/train", headers={"X-API-Key": KEY}, json={"preset": "rapide"})
    assert (response.status_code, response.json()["code"]) == (403, "FORBIDDEN")
    assert trainer.presets == []
    assert registry.loads == 1
    assert client.post("/predict", json=valid_request).json()["model_version"] == "3"
    assert [row["model_version"] for row in database.rows()] == ["3"]


def test_recorded_inferences_survive_a_restart(make_app, registry, database, valid_request):
    registry.serve(version="3")
    with TestClient(make_app()) as client:
        first = client.post("/predict", json=valid_request).json()
    registry.serve(version="5")
    with TestClient(make_app()) as client:  # nouveau démarrage : create_schema() est relancé
        second = client.post("/predict", json=valid_request).json()
    rows = database.rows()
    assert [(str(row["id"]), row["model_version"]) for row in rows] == [
        (first["inference_id"], "3"),
        (second["inference_id"], "5"),
    ]


def test_the_tests_write_only_in_their_temporary_schema(client, database, valid_request):
    response = client.post("/predict", json=valid_request)
    assert response.status_code == 200
    inference_id = response.json()["inference_id"]
    with database.connect() as conn:
        assert conn.execute("SELECT current_schema()").fetchone()[0] == database.schema
        # Seul l'identifiant produit par ce test est cherché dans public : aucune ligne réelle
        # n'est lue ni comptée, et une écriture de l'API de Compose pendant le test n'y change rien.
        if conn.execute("SELECT to_regclass('public.inferences')").fetchone()[0] is not None:
            found = conn.execute("SELECT count(*) FROM public.inferences WHERE id = %s", (inference_id,))
            assert found.fetchone()[0] == 0
    assert [str(row["id"]) for row in database.rows()] == [inference_id]


def test_delivered_contract_and_examples_are_recorded(registry, database):
    """Contrat et exemples livrés par P1 (chemins par défaut), sur un vrai PostgreSQL."""
    delivered = yaml.safe_load(main.CONTRACT_PATH.read_text(encoding="utf-8"))
    features = delivered["features"]
    names = [feature["name"] for feature in features]
    optional = next(feature["name"] for feature in features if not feature.get("required", True))
    integer = next(feature["name"] for feature in features if feature["type"] == "integer")
    examples = json.loads(main.EXAMPLES_PATH.read_text(encoding="utf-8"))
    registry.serve(version="5", threshold=0.4, features=list(reversed(names)))
    without_optional = {key: value for key, value in examples["moyen"].items() if key != optional}
    with TestClient(main.create_app()) as client:
        assert client.get("/health").json()["status"] == "ok"
        for request in [*examples.values(), without_optional]:
            assert client.post("/predict", json=request).status_code == 200
        refused = client.post("/predict", json={**examples["moyen"], integer: "9"})
        assert refused.status_code == 422
        assert [error["field"] for error in refused.json()["errors"]] == [integer]
    rows = database.rows()
    assert len(rows) == len(examples) + 1
    assert {(row["status"], row["model_version"]) for row in rows} == {("success", "5")}
    assert all(set(row["input_data"]) == set(names) for row in rows)
    assert rows[-1]["input_data"][optional] is None
    assert rows[0]["input_data"] == {name: examples[next(iter(examples))][name] for name in names}
