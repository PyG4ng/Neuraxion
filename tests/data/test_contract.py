"""Contrat de données (C1) : format, colonnes interdites, exemples et lignes factices."""

import json
import math
from pathlib import Path
from typing import Any

import pandas as pd
import pytest

from src.data.synthetic import CONTRACT_PATH, make_synthetic_loans, read_contract

EXAMPLES_PATH = CONTRACT_PATH.parent / "examples.json"
TYPES = ("numeric", "integer", "categorical")
PROFILES = ("prudent", "moyen", "risque")


@pytest.fixture(scope="module")
def contract() -> dict[str, Any]:
    return read_contract()


@pytest.fixture(scope="module")
def features(contract: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {f["name"]: f for f in contract["features"]}


def value_errors(feature: dict[str, Any], value: Any) -> list[str]:
    """Écarts d'une valeur au contrat ; liste vide si la valeur est conforme."""
    name, kind = feature["name"], feature["type"]
    if value is None or (isinstance(value, float) and math.isnan(value)) or value is pd.NA:
        return [] if not feature.get("required", True) else [f"{name} : manquant"]
    if kind == "categorical":
        if not isinstance(value, str):
            return [f"{name} : {value!r} n'est pas un texte"]
    elif isinstance(value, bool) or not isinstance(value, int | float):
        return [f"{name} : {value!r} n'est pas un nombre"]
    elif kind == "integer" and not isinstance(value, int):
        return [f"{name} : {value!r} n'est pas entier"]
    errors = []
    if feature.get("allowed") is not None and value not in feature["allowed"]:
        errors.append(f"{name} : {value!r} n'est pas une valeur permise")
    if feature.get("min") is not None and value < feature["min"]:
        errors.append(f"{name} : {value!r} < {feature['min']}")
    if feature.get("max") is not None and value > feature["max"]:
        errors.append(f"{name} : {value!r} > {feature['max']}")
    return errors


def row_errors(features: dict[str, dict[str, Any]], row: dict[str, Any]) -> list[str]:
    """Écarts d'une demande complète au contrat : champs manquants, inconnus ou non conformes."""
    errors = [f"{name} : champ inconnu" for name in row if name not in features]
    for name, feature in features.items():
        if name not in row:
            if feature.get("required", True):
                errors.append(f"{name} : champ absent")
            continue
        errors += value_errors(feature, row[name])
    return errors


# --- Format du contrat -------------------------------------------------------------------


def test_contract_declares_12_to_15_well_formed_features(contract, features):
    assert contract["version"]
    assert 12 <= len(contract["features"]) <= 15
    assert len(features) == len(contract["features"]), "nom de variable répété"
    for feature in contract["features"]:
        assert feature["type"] in TYPES, feature["name"]
        assert isinstance(feature.get("label"), str) and feature["label"], feature["name"]
        assert "example" in feature, feature["name"]
        if feature["type"] == "categorical":
            assert feature.get("allowed"), feature["name"]
            assert len(set(feature["allowed"])) == len(feature["allowed"]), feature["name"]
        if feature.get("min") is not None and feature.get("max") is not None:
            assert feature["min"] <= feature["max"], feature["name"]


def test_each_feature_example_respects_its_own_rules(contract):
    for feature in contract["features"]:
        assert value_errors(feature, feature["example"]) == []


def test_integer_feature_rejects_integral_float(features):
    feature = features["inq_last_6mths"]
    assert value_errors(feature, 10) == []
    assert value_errors(feature, 10.0)


def test_no_forbidden_or_service_column_is_a_feature(contract, features):
    forbidden = {col for group in contract["forbidden_columns"].values() for col in group}
    assert {"grade", "sub_grade", "int_rate", "installment", "funded_amnt_inv"} <= forbidden
    service = contract["service_columns"]
    assert not forbidden & set(features)
    assert not set(features) & {service["date"], *service["evaluation"]}


def test_loan_term_is_not_a_feature_and_scope_is_36_months(contract, features):
    assert "term" not in features
    assert contract["scope"]["term_months"] == 36
    assert contract["scope"]["issue_d_start"] == "2007-06-01"
    assert contract["scope"]["issue_d_end"] == "2015-12-31"


def test_target_statuses_are_disjoint(contract):
    target = contract["target"]
    assert target["column"] == "target"
    assert target["source"] == "loan_status"
    assert target["positive"] and target["negative"]
    assert not set(target["positive"]) & set(target["negative"])


# --- Exemples ------------------------------------------------------------------------------


def test_examples_are_three_complete_valid_requests(features):
    examples = json.loads(Path(EXAMPLES_PATH).read_text(encoding="utf-8"))
    assert tuple(examples) == PROFILES
    for profile, request in examples.items():
        assert set(request) == set(features), profile
        assert row_errors(features, request) == [], profile


# --- Lignes factices -----------------------------------------------------------------------


@pytest.fixture(scope="module")
def loans(contract) -> pd.DataFrame:
    return make_synthetic_loans(1_000, seed=42, contract=contract)


def test_1000_synthetic_rows_respect_the_contract(loans, features):
    assert len(loans) == 1_000
    requests = loans[list(features)].astype(object).to_dict("records")
    errors = [e for request in requests for e in row_errors(features, request)]
    assert errors == [], errors[:5]


def test_synthetic_rows_carry_target_date_and_evaluation_columns(loans, contract, features):
    scope, target = contract["scope"], contract["target"]
    assert list(loans.columns) == [*features, "issue_d", "loan_status", "funded_amnt", "total_pymnt"]
    assert loans["issue_d"].between(scope["issue_d_start"], scope["issue_d_end"]).all()
    assert (loans["issue_d"] < "2015-01-01").all()
    assert loans["loan_status"].isin(target["positive"] + target["negative"]).all()
    default_rate = loans["loan_status"].isin(target["positive"]).mean()
    assert 0.05 < default_rate < 0.35
    assert (loans["funded_amnt"] > 0).all() and (loans["total_pymnt"] >= 0).all()


def test_only_optional_features_have_missing_values(loans, features):
    for name, feature in features.items():
        if feature.get("required", True):
            assert not loans[name].isna().any(), name


def test_same_seed_gives_same_rows_and_other_seed_differs(contract, loans):
    pd.testing.assert_frame_equal(loans, make_synthetic_loans(1_000, seed=42, contract=contract))
    assert not loans.equals(make_synthetic_loans(1_000, seed=7, contract=contract))


def test_generator_follows_a_changed_contract(contract):
    changed = {
        **contract,
        "scope": {**contract["scope"], "issue_d_end": "2013-12-31"},
        "features": [
            {"name": "fico_range_low", "type": "integer", "min": 700, "max": 720, "label": "x", "example": 710},
            {"name": "nouvelle", "type": "categorical", "allowed": ["a", "b"], "label": "x", "example": "a"},
        ],
    }
    loans = make_synthetic_loans(200, seed=1, contract=changed)
    assert loans["fico_range_low"].between(700, 720).all()
    assert set(loans["nouvelle"]) <= {"a", "b"}
    assert (loans["issue_d"] <= "2013-12-31").all()
