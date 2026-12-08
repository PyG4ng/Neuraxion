"""Étape 1 du pipeline : cleaning (tâche M1).

clean() prépare les prêts bruts avant le pipeline scikit-learn : cible, doublons, dates, types
du contrat et valeurs impossibles. Il ne construit aucune variable d'entrée. Les variables
dérivées (les deux ratios de V2, montant sur revenu et solde renouvelable sur revenu) et ce
qui s'apprend sur les données (imputation, standardisation, one-hot) restent dans le pipeline
de build_pipeline(), pour que l'entraînement et /predict appliquent les mêmes règles.
"""

import logging
from collections.abc import Callable, Mapping
from typing import Any

import pandas as pd

from .config import load_config, load_contract

logger = logging.getLogger(__name__)

# Noms de types acceptés dans le contrat. Le contrat de C1 utilise numeric, integer et categorical.
NUMERIC_TYPES = frozenset({"numeric", "number", "float", "integer", "int"})
# Parmi les types numériques, ceux des entiers : une valeur avec une partie décimale y devient
# manquante.
INTEGER_TYPES = frozenset({"integer", "int"})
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
    sans statut) sont écartées. Une colonne target déjà présente est remplacée. Les doublons
    exacts sont ensuite retirés, sur les valeurs reçues : deux prêts qui ne diffèrent que par
    une valeur impossible (un revenu de 0 et un de -1 000) restent deux prêts. issue_d devient
    une date, lue par to_dates(). Les variables du contrat prennent leur type : un nombre pour
    numeric, un texte pour categorical. Pour integer, c'est aussi un nombre, mais une valeur
    avec une partie décimale (2.5) devient manquante, avec un avertissement. Un entier écrit
    10.0, comme dans le fichier brut, reste valable. Enfin, les valeurs de IMPOSSIBLE_VALUES
    deviennent manquantes, sans que la ligne soit écartée. Le DataFrame reçu n'est jamais
    modifié.

    Aucune variable d'entrée n'est ajoutée : /predict n'applique que le pipeline, et une
    variable calculée ici lui manquerait. Les variables dérivées sont calculées dans
    build_pipeline() (voir docs/protocole_validation.md).

    Paramètres
        df : prêts bruts.
        cfg : protocole déjà chargé. Par défaut, load_config().
        contract : contrat de données déjà chargé. Par défaut, load_contract(). Tant que le
            contrat n'existe pas, les types ne sont pas imposés.

    Renvoie
        Un nouveau DataFrame, avec la colonne target (0 ou 1).

    Lève
        ValueError si la colonne loan_status manque : sans elle, la cible ne peut pas être
        vérifiée.
    """
    cfg = load_config() if cfg is None else cfg
    contract = _contract_or_empty() if contract is None else contract
    n_received = len(df)

    out, n_other_status = _with_target(df.copy(), cfg["target"])

    # Doublons cherchés avant toute conversion : après, deux valeurs reçues différentes (un
    # revenu de 0 et un de -1 000, tous deux impossibles) deviendraient égales.
    n_before = len(out)
    out = out.drop_duplicates()
    n_duplicates = n_before - len(out)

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

    logger.info(
        "clean : %d prêts reçus, %d écartés (statut non terminé), %d doublons retirés, "
        "%d valeurs impossibles mises à manquant, %d prêts gardés.",
        n_received,
        n_other_status,
        n_duplicates,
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
    """Ajoute la cible et écarte les autres statuts. Renvoie le tableau et le nombre d'écartés.

    Lève
        ValueError si la colonne source (loan_status) manque : une colonne target déjà
        présente serait sinon gardée sans contrôle.
    """
    source = target["source"]
    if source not in out.columns:
        raise ValueError(
            f"Colonne {source} absente : clean() en a besoin pour construire la cible "
            f"{target['column']} (section target du protocole)."
        )
    mapping = {status: 1 for status in target["positive"]}
    mapping.update({status: 0 for status in target["negative"]})
    labels = out[source].map(mapping)
    keep = labels.notna().to_numpy()
    out = out.loc[keep]
    out[target["column"]] = labels.to_numpy()[keep].astype("int64")
    return out, int((~keep).sum())


def _as_contract_type(values: pd.Series, kind: str, column: str) -> pd.Series:
    """Donne à une colonne le type que lui fixe le contrat."""
    if kind in INTEGER_TYPES:
        return _to_integer(values, column)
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


def _to_integer(values: pd.Series, column: str) -> pd.Series:
    """Convertit une colonne d'entiers en nombres. Une valeur avec une partie décimale devient manquante.

    Le fichier brut écrit les entiers 10.0 : ils sont gardés. Le type pandas reste celui que
    donne _to_numeric() (float64 dès qu'une valeur manque), et le pipeline traite la colonne
    comme une variable numérique.
    """
    numbers = _to_numeric(values, column)
    fraction = numbers.notna() & (numbers % 1 != 0)
    n_fraction = int(fraction.sum())
    if not n_fraction:
        return numbers
    logger.warning("clean : %d valeurs non entières de %s mises à manquant.", n_fraction, column)
    return numbers.mask(fraction)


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
