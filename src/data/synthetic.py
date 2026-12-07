"""Prêts factices conformes au contrat de données, pour les tests et les bouchons.

Aucun fichier n'est lu en dehors du contrat : chaque ligne est tirée d'un générateur
aléatoire à graine fixe. Les lois imitent grossièrement le jeu LendingClub, sans prétendre
le reproduire. Le défaut dépend du score FICO, de l'endettement et de l'historique, pour
qu'un modèle entraîné dessus (modèle factice de R1) apprenne quelque chose.
"""

from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import yaml

# Racine du dépôt : src/data/synthetic.py, puis src/data, puis src, puis la racine.
REPO_ROOT = Path(__file__).resolve().parents[2]
CONTRACT_PATH = REPO_ROOT / "contracts" / "features.yaml"

# Part de valeurs manquantes d'une variable facultative (required: false).
MISSING_RATE = 0.05

# 2015 est réservé au test final et exclu du repli d'entraînement.
TRAINING_END = "2014-12-31"

Generator = Callable[[np.random.Generator, int], np.ndarray]


def read_contract(path: str | Path | None = None) -> dict[str, Any]:
    """Lit contracts/features.yaml (ou le chemin donné) et renvoie son contenu."""
    path = CONTRACT_PATH if path is None else Path(path)
    with path.open(encoding="utf-8") as f:
        contract = yaml.safe_load(f)
    if not isinstance(contract, dict) or not isinstance(contract.get("features"), list):
        raise ValueError(f"{path} : le contrat doit contenir une liste features.")
    return contract


def _choice(values: list[str], weights: list[float]) -> Generator:
    p = np.asarray(weights, dtype=float)
    return lambda rng, n: rng.choice(values, size=n, p=p / p.sum())


# Lois des variables du contrat v0. Une variable absente de ce dictionnaire (ajoutée en v1)
# est tirée uniformément entre ses bornes, ou parmi ses valeurs permises.
_GENERATORS: dict[str, Generator] = {
    "loan_amnt": lambda rng, n: np.round(rng.lognormal(np.log(11_000), 0.55, n) / 25) * 25,
    "annual_inc": lambda rng, n: np.round(rng.lognormal(np.log(62_000), 0.5, n), -2),
    "dti": lambda rng, n: rng.gamma(4.0, 4.5, n),
    "emp_length": _choice(
        ["< 1 year", "1 year", "2 years", "3 years", "4 years", "5 years",
         "6 years", "7 years", "8 years", "9 years", "10+ years"],
        [8, 7, 9, 8, 6, 7, 6, 5, 5, 4, 35],
    ),
    "home_ownership": _choice(["RENT", "MORTGAGE", "OWN", "OTHER"], [45, 45, 9, 1]),
    "verification_status": _choice(["Not Verified", "Source Verified", "Verified"], [35, 35, 30]),
    "purpose": _choice(
        ["debt_consolidation", "credit_card", "home_improvement", "other", "major_purchase",
         "small_business", "car", "medical", "moving", "vacation", "house", "wedding",
         "renewable_energy", "educational"],
        [580, 210, 60, 50, 30, 15, 15, 10, 7, 6, 4, 4, 1, 1],
    ),
    # Tranches de 5 points à partir de 660, comme sur LendingClub.
    "fico_range_low": lambda rng, n: 660 + 5 * np.minimum(rng.poisson(7, n), 37),
    "revol_bal": lambda rng, n: np.round(rng.lognormal(np.log(11_000), 0.9, n)),
    "revol_util": lambda rng, n: rng.beta(2.2, 2.0, n) * 105,
    "open_acc": lambda rng, n: rng.poisson(10, n) + 1,
    "total_acc": lambda rng, n: rng.poisson(23, n) + 2,
    "delinq_2yrs": lambda rng, n: rng.poisson(0.3, n),
    "inq_last_6mths": lambda rng, n: rng.poisson(0.8, n),
    "mort_acc": lambda rng, n: rng.poisson(1.5, n),
}


def _generate_feature(feature: Mapping[str, Any], rng: np.random.Generator, n: int) -> pd.Series:
    """Tire n valeurs d'une variable et les ramène dans ses bornes ou ses valeurs permises."""
    name, kind = feature["name"], feature["type"]
    allowed = feature.get("allowed")
    generator = _GENERATORS.get(name)

    if kind == "categorical":
        values = generator(rng, n) if generator else None
        if allowed:
            if values is None:
                values = rng.choice(allowed, size=n)
            # Une valeur que le contrat ne permet plus est remplacée par une valeur permise.
            outside = ~np.isin(values, allowed)
            values[outside] = rng.choice(allowed, size=int(outside.sum()))
        elif values is None:
            values = rng.choice(["A", "B", "C"], size=n)
        series = pd.Series(values, dtype=object)
    else:
        low = feature.get("min", 0)
        high = feature.get("max", low + 100)
        if allowed:
            values = rng.choice(allowed, size=n).astype(float)
        elif generator:
            values = generator(rng, n).astype(float)
        else:
            values = rng.uniform(low, high, n)
        values = np.clip(values, low, high)
        if kind == "integer":
            # Arrondir peut sortir d'une borne décimale : on reste dans [ceil(min), floor(max)].
            values = np.clip(np.round(values), np.ceil(low), np.floor(high))
            series = pd.Series(values.astype("int64"), dtype="Int64")
        else:
            series = pd.Series(np.round(values, 2), dtype="float64")

    if not feature.get("required", True):
        missing = rng.random(n) < MISSING_RATE
        series = series.mask(missing)
    return series


def _default_probability(df: pd.DataFrame) -> np.ndarray:
    """Probabilité de défaut des lignes, à partir des variables présentes (environ 15 % en moyenne)."""
    logit = np.full(len(df), -1.9)
    effects = {
        "fico_range_low": lambda s: -0.02 * (s - 695),
        "dti": lambda s: 0.03 * (s - 18),
        "revol_util": lambda s: 0.008 * (s - 55),
        "inq_last_6mths": lambda s: 0.2 * s,
        "delinq_2yrs": lambda s: 0.2 * s,
        "annual_inc": lambda s: -0.4 * np.log(s / 62_000),
        "loan_amnt": lambda s: 0.3 * np.log(s / 11_000),
    }
    for name, effect in effects.items():
        if name in df:
            values = df[name].astype(float)
            logit += effect(values.fillna(values.median())).to_numpy()
    if "purpose" in df:
        logit += np.where(df["purpose"] == "small_business", 0.6, 0.0)
    return 1 / (1 + np.exp(-logit))


def make_synthetic_loans(
    n: int, seed: int = 42, *, contract: Mapping[str, Any] | None = None
) -> pd.DataFrame:
    """Génère n prêts terminés, conformes au contrat.

    Paramètres
        n : nombre de lignes.
        seed : graine du générateur ; une même graine donne les mêmes lignes.
        contract : contrat déjà lu. Par défaut, contracts/features.yaml.

    Renvoie
        Un DataFrame avec les variables du contrat, dans l'ordre du contrat, puis issue_d
        (premier jour du mois, dans le périmètre et avant 2015), loan_status (un statut terminé),
        funded_amnt et total_pymnt. Les variables facultatives ont quelques manquants ;
        les autres n'en ont aucun. Les entiers sont de type Int64.
    """
    if n < 0:
        raise ValueError(f"n doit être positif ou nul, pas {n}.")
    contract = read_contract() if contract is None else contract
    rng = np.random.default_rng(seed)

    df = pd.DataFrame({f["name"]: _generate_feature(f, rng, n) for f in contract["features"]})
    if {"open_acc", "total_acc"} <= set(df):
        df["total_acc"] = np.maximum(df["total_acc"], df["open_acc"])

    scope = contract.get("scope", {})
    end = min(pd.Timestamp(scope.get("issue_d_end", TRAINING_END)), pd.Timestamp(TRAINING_END))
    months = pd.date_range(scope.get("issue_d_start", "2007-06-01"), end, freq="MS")
    # Le volume de prêts croît avec le temps, comme sur LendingClub.
    weights = np.exp(0.04 * np.arange(len(months)))
    df["issue_d"] = rng.choice(months.to_numpy(), size=n, p=weights / weights.sum())

    defaulted = rng.random(n) < _default_probability(df)
    target = contract.get("target", {})
    paid_status = (target.get("negative") or ["Fully Paid"])[0]
    default_status = (target.get("positive") or ["Charged Off"])[0]
    df["loan_status"] = np.where(defaulted, default_status, paid_status)

    if "loan_amnt" in df:
        funded = df["loan_amnt"].astype(float).to_numpy()
    else:
        funded = np.round(rng.lognormal(np.log(11_000), 0.55, n) / 25) * 25
    df["funded_amnt"] = funded
    ratio = np.where(defaulted, rng.uniform(0.05, 0.85, n), rng.uniform(1.05, 1.35, n))
    df["total_pymnt"] = np.round(funded * ratio, 2)
    return df
