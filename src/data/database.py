"""Accès à la table PostgreSQL des prêts d'entraînement."""

import os

import pandas as pd
import psycopg
from psycopg.types.json import Jsonb

from src.data.synthetic import REPO_ROOT, read_contract


def connect():
    required = ("POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB")
    missing = [key for key in required if not os.environ.get(key)]
    if missing:
        raise RuntimeError(f"Variables PostgreSQL absentes : {', '.join(missing)}")
    return psycopg.connect(
        host=os.environ.get("POSTGRES_HOST", "localhost"),
        port=int(os.environ.get("POSTGRES_PORT", "5433")),
        user=os.environ["POSTGRES_USER"],
        password=os.environ["POSTGRES_PASSWORD"],
        dbname=os.environ["POSTGRES_DB"],
        connect_timeout=5,
    )


def load_training_frame(frame: pd.DataFrame) -> int:
    """Charge une table vide ; une relance doit fournir exactement les mêmes lignes."""
    if frame.empty or frame["issue_d"].isna().any() or (frame["issue_d"].dt.year >= 2015).any():
        raise ValueError("La table d'entraînement ne peut contenir que des prêts datés avant 2015.")
    with connect() as connection:
        connection.execute("SELECT pg_advisory_xact_lock(%s)", (9137284,))
        connection.execute(
            "CREATE TABLE IF NOT EXISTS training_loans ("
            "issue_d date NOT NULL CHECK (issue_d < DATE '2015-01-01'), "
            "data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'))"
        )
        existing, latest = connection.execute(
            "SELECT count(*), max(issue_d) FROM training_loans"
        ).fetchone()
        if existing:
            if latest is None or latest.year >= 2015:
                raise ValueError("La table contient des dates invalides.")
            if existing != len(frame):
                raise ValueError(
                    "La table d'entraînement existe déjà avec un nombre de lignes différent "
                    "du fichier de développement."
                )
            connection.execute(
                "CREATE TEMP TABLE incoming_training_loans "
                "(LIKE training_loans INCLUDING CONSTRAINTS) ON COMMIT DROP"
            )
        copy_statement = (
            "COPY incoming_training_loans (issue_d, data) FROM STDIN"
            if existing else "COPY training_loans (issue_d, data) FROM STDIN"
        )
        with connection.cursor().copy(copy_statement) as copy:
            for row in frame.itertuples(index=False, name=None):
                values = {}
                for name, value in zip(frame.columns, row, strict=True):
                    if pd.isna(value):
                        values[name] = None
                    elif isinstance(value, pd.Timestamp):
                        values[name] = value.isoformat()
                    elif hasattr(value, "item"):
                        values[name] = value.item()
                    else:
                        values[name] = value
                copy.write_row((values["issue_d"], Jsonb(values)))
        if existing:
            # À effectifs égaux, cette différence vérifie le contenu et la
            # multiplicité de chaque ligne, indépendamment de l'ordre.
            different, = connection.execute(
                "SELECT EXISTS ("
                "SELECT issue_d, data FROM incoming_training_loans "
                "EXCEPT ALL SELECT issue_d, data FROM training_loans)"
            ).fetchone()
            if different:
                raise ValueError(
                    "La table d'entraînement existe déjà avec un contenu différent "
                    "du fichier de développement."
                )
            return 0
    return len(frame)


def read_training_frame() -> pd.DataFrame:
    """Lit les prêts destinés au pipeline d'entraînement."""
    with connect() as connection:
        rows = connection.execute("SELECT data FROM training_loans").fetchall()
    if not rows:
        raise ValueError("La table training_loans est vide.")
    frame = pd.DataFrame([row[0] for row in rows])
    frame["issue_d"] = pd.to_datetime(frame["issue_d"])
    target = read_contract()["target"]
    target_column = target.get("column", target.get("name"))
    if target_column in frame:
        frame[target_column] = frame[target_column].astype("int8")
    return frame


def read_dev_frame() -> pd.DataFrame:
    """Lit le fichier local de développement produit par l'ingestion."""
    data_dir = REPO_ROOT / os.environ.get("DATA_DIR", "data")
    return pd.read_parquet(data_dir / "processed" / "dev.parquet")
