"""Lecture des prêts terminés dans le périmètre du contrat LendingClub."""

from pathlib import Path

import pandas as pd

from src.data.synthetic import read_contract


def load_completed_loans(path: Path) -> pd.DataFrame:
    """Lit les prêts et leurs colonnes de service ; sélectionner les variables du contrat pour entraîner."""
    contract = read_contract()
    scope = contract["scope"]
    target = contract["target"]
    date = contract["service_columns"]["date"]
    status = target["source"]
    target_column = target.get("column", target.get("name"))
    if not target_column:
        raise ValueError("Le contrat doit définir target.column.")
    columns = {
        "term", date, status, *contract["service_columns"]["evaluation"],
        *contract["forbidden_columns"]["reference"],
        *(feature["name"] for feature in contract["features"]),
    }
    labels = dict.fromkeys(target["negative"], 0) | dict.fromkeys(target["positive"], 1)
    batches = []
    for batch in pd.read_csv(path, usecols=sorted(columns), chunksize=100_000, low_memory=False):
        dates = pd.to_datetime(batch[date], format="%b-%Y", errors="coerce")
        selected = (
            batch["term"].str.strip().eq(f"{scope['term_months']} months")
            & dates.between(scope["issue_d_start"], scope["issue_d_end"])
            & batch[status].isin(labels)
        )
        loans = batch.loc[selected].copy()
        loans[date] = dates.loc[selected]
        loans[target_column] = loans[status].map(labels).astype("int8")
        batches.append(loans)
    return pd.concat(batches, ignore_index=True)
