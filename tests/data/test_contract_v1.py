"""Le contrat livré reste utilisable par les quatre variantes V1/V2 et T1/T2."""

import json

import numpy as np
import pandas as pd
import pytest
from pydantic import ValidationError

from src.api.schemas import build_request_model
from src.data.synthetic import REPO_ROOT, make_synthetic_loans, read_contract
from src.training import build_pipeline, run_pipeline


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


REQUIRED = {"loan_amnt", "annual_inc", "dti", "home_ownership", "purpose", "fico_range_low", "revol_bal"}
NEW_BOUNDS = {
    "bc_open_to_buy": 5_000_000,
    "tot_hi_cred_lim": 10_000_000,
    "acc_open_past_24mths": 100,
    "percent_bc_gt_75": 100,
    "mo_sin_old_rev_tl_op": 1200,
    "num_rev_tl_bal_gt_0": 100,
}


def _moyen() -> dict:
    return json.loads((REPO_ROOT / "contracts/examples.json").read_text(encoding="utf-8"))["moyen"]


def test_v1_requires_exactly_the_seven_documented_fields():
    contract = read_contract()
    features = contract["features"]
    assert {f["name"] for f in features if f.get("required", True)} == REQUIRED
    optional = {f["name"] for f in features} - REQUIRED
    assert len(optional) == 8
    request_model = build_request_model(contract)
    example = _moyen()
    minimal = {name: example[name] for name in REQUIRED}
    sent = request_model.model_validate(minimal).model_dump()
    assert all(sent[name] is None for name in optional)
    for name in REQUIRED:
        with pytest.raises(ValidationError) as error:
            request_model.model_validate({key: value for key, value in minimal.items() if key != name})
        assert [item["loc"] for item in error.value.errors()] == [(name,)]


@pytest.mark.parametrize("code", ["OTHER", "NONE", "ANY"])
def test_v1_accepts_the_rare_housing_codes(code):
    build_request_model(read_contract()).model_validate({**_moyen(), "home_ownership": code})


def test_t2_passes_the_new_amounts_to_log1p():
    pipeline = build_pipeline({"transformation": "T2"}, contract=read_contract())
    blocks = {name: columns for name, _, columns in pipeline.named_steps["transformation"].transformers}
    assert {"bc_open_to_buy", "tot_hi_cred_lim"} <= set(blocks["montants"])


@pytest.mark.parametrize(("name", "maximum"), NEW_BOUNDS.items())
def test_new_fields_accept_their_max_and_refuse_more(name, maximum):
    contract = read_contract()
    feature = next(f for f in contract["features"] if f["name"] == name)
    assert (feature["min"], feature["max"]) == (0, maximum)
    request_model = build_request_model(contract)
    request_model.model_validate({**_moyen(), name: maximum})
    with pytest.raises(ValidationError) as error:
        request_model.model_validate({**_moyen(), name: maximum + 1})
    assert [item["loc"] for item in error.value.errors()] == [(name,)]
