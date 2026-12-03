"""Étape 1 du pipeline : cleaning (tâche M1).

clean() prépare les prêts bruts avant le pipeline scikit-learn : cible, dates, types du
contrat, valeurs impossibles et doublons. Il ne construit aucune variable d'entrée. Les
variables dérivées (V2, comme l'ancienneté du crédit) et ce qui s'apprend sur les données
(imputation, standardisation, one-hot) restent dans le pipeline de build_pipeline(), pour que
l'entraînement et /predict appliquent les mêmes règles.
"""

import logging
from collections.abc import Callable, Mapping
from typing import Any

import pandas as pd

from .config import load_config, load_contract

logger = logging.getLogger(__name__)

# Noms de types acceptés dans le contrat, tant que le format de C1 n'est pas fixé.
NUMERIC_TYPES = frozenset({"numeric", "number", "float", "integer", "int"})
CATEGORICAL_TYPES = frozenset({"categorical", "category", "string", "str"})

# Valeurs impossibles. Chaque règle renvoie True pour une valeur impossible, qui devient
# manquante : la ligne est gardée et le pipeline remplace cette valeur comme les autres
# manquants. Une règle ne s'applique que si sa colonne est présente.
IMPOSSIBLE_VALUES: dict[str, Callable[[pd.Series], pd.Series]] = {
    "loan_amnt": lambda s: s <= 0,
    "annual_inc": lambda s: s <= 0,  # revenu nul ou négatif
    "dti": lambda s: s < 0,  # dette sur revenu négative
    "revol_bal": lambda s: s < 0,
    "revol_util": lambda s: s < 0,  # plus de 100 % reste possible (crédit dépassé)
    "fico_range_low": lambda s: (s < 300) | (s > 850),  # un score FICO va de 300 à 850
    "fico_range_high": lambda s: (s < 300) | (s > 850),
    "open_acc": lambda s: s < 0,
    "total_acc": lambda s: s < 0,
    "delinq_2yrs": lambda s: s < 0,
    "inq_last_6mths": lambda s: s < 0,
    "pub_rec": lambda s: s < 0,
}

# Format des dates dans le fichier LendingClub, par exemple Dec-2013.
_RAW_MONTH_FORMAT = "%b-%Y"


def clean(
    df: pd.DataFrame,
    *,
    cfg: Mapping[str, Any] | None = None,
    contract: Mapping[str, Any] | None = None,
) -> pd.DataFrame:
    """Nettoie les prêts bruts et construit la cible.

    Les prêts arrivent de la table d'entraînement, de dev.parquet ou de
    make_synthetic_loans(n, seed) : variables du contrat, plus loan_status, issue_d,
    funded_amnt et total_pymnt.

    Les étapes s'enchaînent dans cet ordre. La colonne target est construite à partir de
    loan_status selon la section target du protocole, et les lignes aux autres statuts (ou
    sans statut) sont écartées. issue_d devient une date, lue par to_dates(). Les variables du
    contrat prennent ensuite leur type : un nombre pour numeric, un texte pour categorical. Les
    valeurs de IMPOSSIBLE_VALUES deviennent manquantes, sans que la ligne soit écartée. Enfin,
    les doublons exacts sont retirés. Le DataFrame reçu n'est jamais modifié.

    Aucune variable d'entrée n'est ajoutée : /predict n'applique que le pipeline, et une
    variable calculée ici lui manquerait. Les variables dérivées sont calculées dans
    build_pipeline() (voir docs/protocole_validation.md).

    Paramètres
        df : prêts bruts.
        cfg : protocole déjà chargé. Par défaut, load_config().
        contract : contrat de données déjà chargé. Par défaut, load_contract(). Tant que le
            contrat n'existe pas, les types ne sont pas imposés.

    Renvoie
        Un nouveau DataFrame, avec la colonne target (0 ou 1) quand loan_status est présent.
    """
    cfg = load_config() if cfg is None else cfg
    contract = _contract_or_empty() if contract is None else contract
    n_received = len(df)

    out, n_other_status = _with_target(df.copy(), cfg["target"])

    date_column = cfg["split"]["date_column"]
    if date_column in out.columns:
        out[date_column] = to_dates(out[date_column])

    for column, kind in _feature_types(contract).items():
        if column in out.columns:
            out[column] = _as_contract_type(out[column], kind, column)

    n_impossible = 0
    for column, is_impossible in IMPOSSIBLE_VALUES.items():
        if column in out.columns:
            values = _to_numeric(out[column], column)
            impossible = is_impossible(values)
            n_impossible += int(impossible.sum())
            out[column] = values.mask(impossible)

    n_before = len(out)
    out = out.drop_duplicates()

    logger.info(
        "clean : %d prêts reçus, %d écartés (statut non terminé), %d doublons retirés, "
        "%d valeurs impossibles mises à manquant, %d prêts gardés.",
        n_received,
        n_other_status,
        n_before - len(out),
        n_impossible,
        len(out),
    )
    return out


def to_dates(values: pd.Series) -> pd.Series:
    """Convertit une colonne de dates en datetime64.

    Accepte le format du fichier brut (Dec-2013), les dates ISO (2013-12-01), les objets date
    que renvoie PostgreSQL et les colonnes déjà converties. Une valeur illisible devient NaT.
    temporal_split() s'en sert aussi.
    """
    if pd.api.types.is_datetime64_any_dtype(values):
        return values
    dates = pd.to_datetime(values, format=_RAW_MONTH_FORMAT, errors="coerce")
    unread = dates.isna() & values.notna()
    if unread.any():
        iso = pd.to_datetime(values.where(unread), format="ISO8601", errors="coerce")
        dates = dates.fillna(iso)
    return dates


def _with_target(out: pd.DataFrame, target: Mapping[str, Any]) -> tuple[pd.DataFrame, int]:
    """Ajoute la cible et écarte les autres statuts. Renvoie le tableau et le nombre d'écartés."""
    if target["source"] not in out.columns:
        return out, 0
    mapping = {status: 1 for status in target["positive"]}
    mapping.update({status: 0 for status in target["negative"]})
    labels = out[target["source"]].map(mapping)
    keep = labels.notna().to_numpy()
    out = out.loc[keep]
    out[target["column"]] = labels.to_numpy()[keep].astype("int64")
    return out, int((~keep).sum())


def _as_contract_type(values: pd.Series, kind: str, column: str) -> pd.Series:
    """Donne à une colonne le type que lui fixe le contrat."""
    if kind in NUMERIC_TYPES:
        return _to_numeric(values, column)
    if kind in CATEGORICAL_TYPES:
        return values.astype(str)  # avec pandas 3, un manquant reste manquant
    logger.warning("clean : type %r inconnu pour %s, colonne laissée telle quelle.", kind, column)
    return values


def _to_numeric(values: pd.Series, column: str) -> pd.Series:
    """Convertit une colonne en nombres. Une valeur illisible devient manquante, avec un avertissement."""
    if pd.api.types.is_numeric_dtype(values):
        return values
    numbers = pd.to_numeric(values, errors="coerce")
    n_lost = int((numbers.isna() & values.notna()).sum())
    if n_lost:
        logger.warning("clean : %d valeurs non numériques de %s mises à manquant.", n_lost, column)
    return numbers


def _feature_types(contract: Mapping[str, Any]) -> dict[str, str]:
    """Type de chaque variable du contrat, en minuscules.

    Format supposé en attendant C1, comme dans pipeline.py : une clé features, liste d'entrées
    qui ont chacune un name et un type, ou dictionnaire indexé par nom. Une variable sans type
    est ignorée.
    """
    features = contract.get("features") or []
    if isinstance(features, Mapping):
        entries = [
            {"name": name, **spec} if isinstance(spec, Mapping) else {"name": name, "type": spec}
            for name, spec in features.items()
        ]
    else:
        entries = [item for item in features if isinstance(item, Mapping)]
    return {
        str(item["name"]): str(item["type"]).strip().lower()
        for item in entries
        if "name" in item and item.get("type") is not None
    }


def _contract_or_empty() -> dict[str, Any]:
    """Le contrat de C1 s'il existe déjà, sinon un contrat vide : les types ne sont alors pas imposés."""
    try:
        return load_contract()
    except FileNotFoundError:
        logger.warning("clean : contracts/features.yaml absent, les types du contrat ne sont pas imposés.")
        return {}
