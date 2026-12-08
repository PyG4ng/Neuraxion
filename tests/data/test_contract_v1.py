"""Le contrat livré reste utilisable par les quatre variantes V1/V2 et T1/T2."""

import json

import numpy as np
import pandas as pd
import pytest

from src.api.schemas import build_request_model
from src.data.synthetic import REPO_ROOT, make_synthetic_loans, read_contract
from src.training import run_pipeline


@pytest.mark.parametrize("variables", ["V1", "V2"])
@pytest.mark.parametrize("transformation", ["T1", "T2"])
def test_v1_pipeline_predicts_examples_and_all_optional_fields_missing(variables, transformation):
    contract = read_contract()
    examples = json.loads((REPO_ROOT / "contracts/examples.json").read_text(encoding="utf-8"))
    request_model = build_request_model(contract)
    minimal = {
        feature["name"]: examples["moyen"][feature["name"]]
        for feature in contract["features"] if feature.get("required", True)
    }
    rows = [request_model.model_validate(row).model_dump() for row in [*examples.values(), minimal]]
    result = run_pipeline(
        make_synthetic_loans(800, seed=42, contract=contract),
        {"variables": variables, "transformation": transformation},
        contract=contract,
    )
    assert result.contract_version == "v1"
    assert result.features == [feature["name"] for feature in contract["features"]]
    assert {"loan_amnt", "annual_inc", "revol_bal"} <= set(result.features)
    probabilities = result.model.predict_proba(pd.DataFrame(rows)[result.features])
    assert probabilities.shape == (4, 2)
    assert np.isfinite(probabilities).all()
    assert ((probabilities >= 0) & (probabilities <= 1)).all()
    np.testing.assert_allclose(probabilities.sum(axis=1), 1)
