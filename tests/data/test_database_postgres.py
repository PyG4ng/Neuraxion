"""Tests réels : NEURAXION_POSTGRES_TEST=1 et base dédiée POSTGRES_DB=test_*."""

import os
from uuid import uuid4

import pandas as pd
import pytest

from src.data import database


@pytest.fixture
def isolated_database(monkeypatch):
    if os.environ.get("NEURAXION_POSTGRES_TEST") != "1":
        pytest.skip("Test PostgreSQL réel non activé.")
    if not os.environ.get("POSTGRES_DB", "").startswith("test_"):
        pytest.fail("Utiliser une base dédiée dont le nom commence par test_.")
    schema = "ingestion_test_" + uuid4().hex
    original_connect = database.connect
    with original_connect() as connection:
        connection.execute(f'CREATE SCHEMA "{schema}"')

    def scoped_connect():
        connection = original_connect()
        connection.execute(f'SET search_path TO "{schema}"')
        return connection

    monkeypatch.setattr(database, "connect", scoped_connect)
    try:
        yield
    finally:
        with original_connect() as connection:
            connection.execute(f'DROP SCHEMA "{schema}" CASCADE')


@pytest.fixture
def loans():
    return pd.DataFrame({
        "issue_d": pd.to_datetime(["2014-01-01", "2014-01-01", "2014-02-01"]),
        "loan_amnt": [1000.0, 1000.0, 2000.0],
        "target": [0, 0, 1],
        "note": [None, None, "terminé"],
    })


def test_identical_rows_in_different_order_are_not_reinserted(isolated_database, loans):
    assert database.load_training_frame(loans) == 3
    reordered = loans.iloc[::-1, ::-1].reset_index(drop=True)
    assert database.load_training_frame(reordered) == 0
    with database.connect() as connection:
        assert connection.execute("SELECT count(*) FROM training_loans").fetchone()[0] == 3


@pytest.mark.parametrize("change", ["amount", "date", "duplicates", "column", "null"])
def test_changed_content_is_rejected_without_writing(isolated_database, loans, change):
    database.load_training_frame(loans)
    changed = loans.copy()
    if change == "amount":
        changed.loc[0, "loan_amnt"] += 1
    elif change == "date":
        changed.loc[0, "issue_d"] = pd.Timestamp("2013-01-01")
    elif change == "duplicates":
        changed = loans.iloc[[0, 2, 2]].reset_index(drop=True)
    elif change == "column":
        changed["extra"] = 1
    else:
        changed.loc[0, "note"] = "renseigné"
    with database.connect() as connection:
        before = connection.execute("SELECT issue_d, data FROM training_loans").fetchall()
    with pytest.raises(ValueError, match="contenu différent"):
        database.load_training_frame(changed)
    with database.connect() as connection:
        after = connection.execute("SELECT issue_d, data FROM training_loans").fetchall()
    assert sorted(map(repr, after)) == sorted(map(repr, before))
    assert database.load_training_frame(loans) == 0


def test_database_change_is_detected(isolated_database, loans):
    database.load_training_frame(loans)
    with database.connect() as connection:
        connection.execute("UPDATE training_loans SET issue_d = DATE '2013-01-01'")
    with pytest.raises(ValueError, match="contenu différent"):
        database.load_training_frame(loans)
