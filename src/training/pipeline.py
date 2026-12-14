"""Étape 2 du pipeline (training) et enchaînement complet, sans MLflow (tâche M2).

build_pipeline() construit le pipeline scikit-learn d'un préréglage : types, variables
construites de V2, transformation T1 ou T2, puis le modèle. run_pipeline() enchaîne cleaning,
découpage, entraînement et validation, et renvoie un PipelineResult que P3 enregistre dans
MLflow. Toute la transformation des variables est dans le pipeline : l'entraînement et
/predict appliquent exactement les mêmes règles (§6 du cahier des charges).

Les modèles enregistrés font référence aux fonctions to_model_types, add_v2_ratios,
v2_feature_names_out et log1p_nonnegative de ce module : les renommer empêcherait de les
recharger.
"""

import json
import logging
import time
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer, make_column_selector
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.impute import MissingIndicator, SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, OneHotEncoder, StandardScaler

from .cleaning import CATEGORICAL_TYPES, NUMERIC_TYPES, clean
from .config import check_promotion_metric, load_config, load_contract, resolve_preset
from .split import temporal_split
from .validation import choose_decision_threshold, evaluate

logger = logging.getLogger(__name__)

# Colonnes qui ne sont jamais des variables d'entrée, en plus de celles du protocole (cible,
# loan_status, issue_d, funded_amnt, total_pymnt) et des listes du contrat : le grade et le
# taux (hypothèse H3 du plan), et deux colonnes qui en découlent ou ne sont pas connues à la demande.
_FORBIDDEN = ("grade", "sub_grade", "int_rate", "installment", "funded_amnt_inv")

# Durée du prêt dans le fichier LendingClub (" 36 months"). Ce n'est pas une variable (le
# contrat l'interdit, section perimetre) : run_pipeline() vérifie seulement sa valeur quand
# la colonne est présente.
TERM_COLUMN = "term"

# Variables construites de V2 : nom de la colonne ajoutée, puis (numérateur, dénominateur).
# Le revenu annual_inc est annuel. L'ancienneté du crédit et le FICO moyen, prévus au départ,
# sont abandonnés (voir docs/protocole_validation.md).
V2_RATIOS: dict[str, tuple[str, str]] = {
    "loan_amnt_to_income": ("loan_amnt", "annual_inc"),
    "revol_bal_to_income": ("revol_bal", "annual_inc"),
}

# T2 : montants en dollars, passés au log1p. Une variable numérique est un montant si son unité
# dans le contrat est dans AMOUNT_UNITS (casse ignorée) ou si son nom est dans AMOUNT_COLUMNS.
# Mêmes règles que make_t2 du notebook 05 (P4, PR #47), pour que son raccord donne les mêmes
# probabilités.
AMOUNT_UNITS = ("dollars", "dollars par an", "usd", "$", "usd par an")
AMOUNT_COLUMNS = ("loan_amnt", "annual_inc", "revol_bal", "tot_cur_bal", "total_rev_hi_lim", "avg_cur_bal")
# T2 : part minimale d'une modalité dans l'entraînement pour garder sa propre colonne.
RARE_MIN_FREQUENCY = 0.01

# Modèles du protocole et réglages par défaut. model_params les complète ou les remplace, et
# la graine du protocole est ajoutée d'office. max_iter laisse lbfgs converger.
_MODELS: dict[str, tuple[type, dict[str, Any]]] = {
    "logistic_regression": (LogisticRegression, {"max_iter": 2000}),
    "hist_gradient_boosting": (HistGradientBoostingClassifier, {}),
    "random_forest": (RandomForestClassifier, {}),
}

_AMOUNT_NAMES = "|".join(AMOUNT_COLUMNS)

# Types à déclarer à MLflow quand il enregistre le pipeline au format skops, son format par
# défaut depuis MLflow 3 : mlflow.sklearn.log_model(..., skops_trusted_types=list(SKOPS_TRUSTED_TYPES)).
# Sans cette liste, MLflow refuse d'enregistrer le modèle : les étapes de ce module et les
# arbres de HistGradientBoosting et de la forêt aléatoire ne sont pas autorisés d'office.
# Un test vérifie que la liste couvre tous les préréglages possibles.
SKOPS_TRUSTED_TYPES = (
    "numpy.dtype",
    "sklearn.ensemble._hist_gradient_boosting.predictor.TreePredictor",
    "sklearn.tree._tree.Tree",
    "src.training.pipeline.add_v2_ratios",
    "src.training.pipeline.log1p_nonnegative",
    "src.training.pipeline.to_model_types",
    "src.training.pipeline.v2_feature_names_out",
)


@dataclass(frozen=True)
class PipelineResult:
    """Résultat d'une exécution de run_pipeline(), sans MLflow.

    P3 (train_and_promote) l'enregistre dans MLflow et décide de la promotion avec
    should_promote(metric_value, promotion.threshold, promotion.greater_is_better,
    champion_value), où champion_value est la ROC-AUC du @champion en place, ou None
    s'il n'y en a pas ou si c'est le modèle factice. Il refuse aussi un modèle dont les
    variables ne sont pas exactement celles du contrat de données.

    Attributs
        model : pipeline scikit-learn entraîné. Il prend les colonnes de features, avec les
            valeurs brutes du formulaire, et sa méthode predict_proba donne en colonne 1 la
            probabilité de défaut.
        preset : nom du préréglage (default, rapide, faible), ou name du dictionnaire
            (custom par défaut).
        params : paramètres à enregistrer avec le run, tous de type simple. data_source dit
            d'où viennent les prêts : dataframe (passés par l'appelant) ou postgresql (table
            d'entraînement).
        metrics : métriques de validation (2014), avec exactement les clés de METRIC_KEYS.
        metric_name : nom de la métrique de promotion (promotion.metric, donc roc_auc).
        metric_value : valeur de cette métrique sur la validation.
        decision_threshold : seuil de décision choisi sur la validation.
        features : colonnes d'entrée attendues par model, dans l'ordre.
        input_example : quelques lignes d'entrée (nombres en float64, catégories en texte),
            pour la signature du modèle dans MLflow.
        contract_version : version du contrat de données utilisé, ou None.
        n_train : nombre de prêts d'entraînement, après l'éventuel tirage.
        n_valid : nombre de prêts de validation.
        duration_s : durée de l'exécution, en secondes.
    """

    model: Pipeline
    preset: str
    params: dict[str, Any]
    metrics: dict[str, float]
    metric_name: str
    metric_value: float
    decision_threshold: float
    features: list[str]
    input_example: pd.DataFrame
    contract_version: str | None
    n_train: int
    n_valid: int
    duration_s: float


@dataclass(frozen=True)
class _Columns:
    """Variables d'entrée rangées selon la transformation qu'elles reçoivent."""

    numeric: list[str]
    categorical: list[str]
    amounts: list[str]  # numériques en dollars, passées au log1p par T2

    @property
    def all(self) -> list[str]:
        return [*self.numeric, *self.categorical]


def build_pipeline(
    preset: str | Mapping[str, Any],
    contract: Mapping[str, Any],
    *,
    cfg: Mapping[str, Any] | None = None,
) -> Pipeline:
    """Construit le pipeline scikit-learn, non entraîné, d'un préréglage.

    Le pipeline reçoit les colonnes brutes des variables, celles du formulaire de /predict,
    et enchaîne quatre étapes.
        types : les nombres passent en float64, les catégories en texte (object), et tout
            manquant devient NaN. L'entraînement et /predict donnent ainsi les mêmes entrées
            aux étapes suivantes.
        variables (V2 seulement) : ajoute les ratios de V2_RATIOS, montant sur revenu et
            solde renouvelable sur revenu.
        transformation : T1 ou T2, construite à partir des types du contrat.
        model : le modèle du préréglage, avec ses model_params et la graine du protocole.

    T1 remplace les manquants par la médiane (numériques) ou par la modalité la plus fréquente
    (catégorielles), standardise les numériques et code les catégories en one-hot. Une
    modalité jamais vue à l'entraînement donne une ligne de zéros. T2 reprend T1 et passe
    d'abord les montants en dollars au log1p. Elle ajoute une colonne 0/1 par variable qui a
    des manquants dans l'entraînement, et regroupe dans une colonne commune les modalités de
    moins de 1 % de l'entraînement, avec celles jamais vues. Médianes, moyennes, modalités et
    listes de colonnes sont apprises sur l'entraînement seulement.

    Sans contrat typé (contrat vide), les variables numériques et catégorielles sont reconnues
    au type de leurs données.

    Paramètres
        preset : nom de préréglage ou dictionnaire, comme pour resolve_preset().
        contract : contrat de données lu par load_contract().
        cfg : protocole déjà chargé. Par défaut, load_config().

    Renvoie
        Un sklearn.pipeline.Pipeline non entraîné, dont la dernière étape s'appelle model.

    Lève
        ValueError pour un préréglage non permis, une variable sans type connu dans le
        contrat, des model_params refusés par le modèle, ou V2 sans loan_amnt, annual_inc
        et revol_bal parmi les variables.
    """
    cfg = load_config() if cfg is None else cfg
    spec = resolve_preset(preset, cfg)
    columns = _column_roles(spec, contract)

    steps: list[tuple[str, Any]] = [
        ("types", FunctionTransformer(to_model_types, feature_names_out="one-to-one")),
    ]
    if spec["variables"] == "V2":
        if columns is not None:
            needed = {name for pair in V2_RATIOS.values() for name in pair}
            missing = sorted(needed - set(columns.all))
            if missing:
                raise ValueError(
                    f"V2 a besoin de {', '.join(sorted(needed))} parmi les variables. "
                    f"Manquantes : {', '.join(missing)}."
                )
            columns = _Columns(
                numeric=[*columns.numeric, *V2_RATIOS],
                categorical=columns.categorical,
                amounts=columns.amounts,
            )
        steps.append(
            ("variables", FunctionTransformer(add_v2_ratios, feature_names_out=v2_feature_names_out))
        )
    steps.append(("transformation", _transformer(spec["transformation"], columns)))
    steps.append(("model", _model(spec, cfg["seed"])))
    return Pipeline(steps)


def run_pipeline(
    df: pd.DataFrame | None = None,
    preset: str | Mapping[str, Any] = "default",
    *,
    cfg: Mapping[str, Any] | None = None,
    contract: Mapping[str, Any] | None = None,
) -> PipelineResult:
    """Enchaîne cleaning, découpage, entraînement et validation, sans MLflow.

    clean(), puis temporal_split(). L'entraînement et la validation sont ensuite triés sur
    toutes leurs colonnes, la date d'abord. Le résultat ne dépend donc pas de l'ordre dans
    lequel PostgreSQL renvoie les lignes, ni pour le tirage de rapide, ni pour les modèles qui
    tirent au hasard (HistGradientBoosting, forêt aléatoire). Si le préréglage a un
    sample_size, on tire ce nombre de prêts d'entraînement avec la graine, sans toucher à la
    validation. build_pipeline() est entraîné sur l'entraînement, puis donne les probabilités
    de défaut de la validation 2014. choose_decision_threshold() et evaluate() travaillent sur
    ces probabilités. La fonction n'appelle jamais MLflow : P3 enregistre le résultat.

    Paramètres
        df : prêts bruts (variables du contrat, loan_status, issue_d, funded_amnt et
            total_pymnt), déjà limités au périmètre : des prêts de 36 mois, comme dans la
            table de D1. Si une colonne term est présente, un prêt d'une autre durée est
            refusé. Si None, la fonction lit la table d'entraînement de PostgreSQL avec
            src.data.read_training_frame() (D1) : c'est ainsi que train_and_promote(preset)
            l'appelle. PostgreSQL doit alors tourner, avec la table remplie par l'ingestion.
            La fonction n'entraîne jamais sur des prêts factices à la place : pour un essai,
            on les passe ici, par exemple make_synthetic_loans(1000, 42) (C1). Les notebooks
            passent read_dev_frame(), les tests leurs propres prêts.
        preset : nom d'un préréglage (default, rapide, faible), ou dictionnaire des changements
            appliqués à la configuration de référence (voir resolve_preset()).
        cfg : protocole déjà chargé. Par défaut, load_config(). Un protocole passé tel quel
            est contrôlé comme le fichier : promotion.metric doit valoir roc_auc.
        contract : contrat déjà chargé. Par défaut, load_contract(). Il doit lister les
            variables : sans contrat, la fonction n'entraîne pas.

    Renvoie
        Un PipelineResult.

    Lève
        ValueError si promotion.metric n'est pas roc_auc, si le contrat ne liste aucune
        variable, si une colonne réservée est demandée, si une variable est hors du contrat
        ou absente des données, si un prêt n'a pas la durée du périmètre (colonne term), si
        les colonnes de profit manquent, ou si l'entraînement ou la validation n'a qu'une
        classe. clean() et temporal_split() ont leurs propres erreurs (prêt daté de 2015 ou
        après, période vide).
        RuntimeError si df vaut None et que src.data ne fournit pas read_training_frame()
        (branche sans D1). Sans df, les erreurs de read_training_frame() (variables
        PostgreSQL absentes, serveur injoignable, table vide) remontent telles quelles.
        FileNotFoundError si contract vaut None alors que contracts/features.yaml n'existe pas.
    """
    started = time.perf_counter()
    cfg = load_config() if cfg is None else cfg
    # load_config() contrôle le fichier, mais pas un protocole passé tel quel (notebook).
    check_promotion_metric(cfg, source="protocole passé à run_pipeline()")
    spec = resolve_preset(preset, cfg)
    if contract is None:
        contract = load_contract()
    # Contrôle fait avant clean() : il ne dépend que du préréglage et du contrat. Fait après,
    # une colonne réservée typée par le contrat (issue_d en nombre, par exemple) fausserait le
    # nettoyage et cacherait la vraie erreur.
    _check_requested_columns(spec, contract, cfg)
    data_source = "dataframe"
    if df is None:
        df, data_source = _read_training_frame(), "postgresql"
    _check_term(df, cfg)

    data = clean(df, cfg=cfg, contract=contract)
    train, valid = temporal_split(data, cfg)
    train = _stable_order(train, cfg)
    valid = _stable_order(valid, cfg)
    if spec["sample_size"] is not None and len(train) > spec["sample_size"]:
        train = train.sample(n=spec["sample_size"], random_state=cfg["seed"])

    features = _input_columns(contract, spec, data)
    y_train = _labels(train, cfg, "l'entraînement")
    y_valid = _labels(valid, cfg, "la validation")
    profit = _profit(valid, cfg)
    if profit is None:
        raise ValueError(
            "Colonnes total_pymnt ou funded_amnt absentes : le seuil de décision se choisit sur "
            "le profit réalisé (section business du protocole)."
        )

    model = build_pipeline(spec, contract, cfg=cfg)
    model.fit(train[features], y_train)
    proba = _default_probability(model, valid[features])
    threshold = choose_decision_threshold(y_valid, proba, profit, cfg=cfg)
    metrics = evaluate(y_valid, proba, threshold, profit)

    metric_name = cfg["promotion"]["metric"]
    version = contract.get("version")
    contract_version = None if version is None else str(version)
    split = cfg["split"]
    params = {
        "preset": spec["name"],
        "model": spec["model"],
        "model_params": json.dumps(spec["model_params"], sort_keys=True),
        "variables": spec["variables"],
        "transformation": spec["transformation"],
        "sample_size": spec["sample_size"],
        "features": ",".join(features),
        "seed": cfg["seed"],
        "protocol_version": str(cfg["protocol_version"]),
        "train_period": f"{split['train']['start']} / {split['train']['end']}",
        "valid_period": f"{split['valid']['start']} / {split['valid']['end']}",
        "n_train": len(train),
        "n_valid": len(valid),
        "decision_threshold": float(threshold),
        "contract_version": contract_version,
        "data_source": data_source,
    }
    duration = time.perf_counter() - started
    logger.info(
        "run_pipeline : %s (données %s), %d prêts d'entraînement, %d de validation, "
        "ROC-AUC %.4f, seuil de décision %.2f, %.1f s.",
        spec["name"],
        data_source,
        len(train),
        len(valid),
        metrics["roc_auc"],
        threshold,
        duration,
    )
    example_source = valid if len(valid) else train
    return PipelineResult(
        model=model,
        preset=spec["name"],
        params=params,
        metrics=metrics,
        metric_name=metric_name,
        metric_value=float(metrics[metric_name]),
        decision_threshold=float(threshold),
        features=features,
        input_example=to_model_types(example_source[features].head(5)),
        contract_version=contract_version,
        n_train=len(train),
        n_valid=len(valid),
        duration_s=duration,
    )


# ---------------------------------------------------------------------------------------
# Étapes du pipeline. Les modèles enregistrés y font référence : ne pas les renommer.
# ---------------------------------------------------------------------------------------
def to_model_types(X: pd.DataFrame) -> pd.DataFrame:
    """Étape types : nombres et booléens en float64, le reste en object, manquants en NaN.

    clean() peut produire des types nullables de pandas (Int64, str) avec pd.NA, et /predict
    envoie des float64 et des object avec None ou NaN. Les imputeurs de scikit-learn ne
    reconnaissent pas tous ces manquants : cette étape les ramène tous à NaN. Elle reprend
    to_sklearn_types du notebook 05 (P4).
    """
    if not isinstance(X, pd.DataFrame):
        raise TypeError("Le pipeline attend un DataFrame dont les colonnes sont les variables.")
    columns = {}
    for name in X.columns:
        values = X[name]
        if pd.api.types.is_bool_dtype(values) or pd.api.types.is_numeric_dtype(values):
            numbers = pd.to_numeric(values, errors="coerce")
            columns[name] = pd.Series(
                numbers.to_numpy(dtype="float64", na_value=np.nan), index=X.index, name=name
            )
        else:
            values = values.astype(object)
            columns[name] = values.where(values.notna(), np.nan)
    return pd.DataFrame(columns, index=X.index)


def add_v2_ratios(X: pd.DataFrame) -> pd.DataFrame:
    """Étape variables de V2 : ajoute les colonnes de V2_RATIOS.

    Un dénominateur nul, négatif ou manquant donne NaN, que la transformation remplace ensuite
    comme les autres manquants.
    """
    needed = sorted({name for pair in V2_RATIOS.values() for name in pair})
    missing = [name for name in needed if name not in X.columns]
    if missing:
        raise ValueError(f"V2 a besoin des colonnes {', '.join(needed)}. Manquantes : {', '.join(missing)}.")
    out = X.copy()
    for name, (numerator, denominator) in V2_RATIOS.items():
        top = pd.to_numeric(out[numerator], errors="coerce").to_numpy(dtype="float64", na_value=np.nan)
        bottom = pd.to_numeric(out[denominator], errors="coerce").to_numpy(dtype="float64", na_value=np.nan)
        with np.errstate(divide="ignore", invalid="ignore"):
            out[name] = np.where(bottom > 0, top / bottom, np.nan)
    return out


def v2_feature_names_out(transformer: Any, input_features: Any) -> np.ndarray:
    """Noms des colonnes après l'étape variables de V2 : celles reçues, puis les ratios."""
    return np.asarray([*input_features, *V2_RATIOS], dtype=object)


def log1p_nonnegative(x: Any) -> np.ndarray:
    """log1p des montants (T2). Une valeur négative devient manquante (NaN)."""
    values = np.asarray(x, dtype=float)
    out = np.full_like(values, np.nan)
    ok = values >= 0
    out[ok] = np.log1p(values[ok])
    return out


def _transformer(name: str, columns: _Columns | None) -> ColumnTransformer:
    """T1 ou T2. Avec columns None, les colonnes sont reconnues au type de leurs données."""
    if columns is None:
        numeric: Any = make_column_selector(dtype_include="number")
        categorical: Any = make_column_selector(dtype_exclude="number")
        amounts: Any = make_column_selector(pattern=f"^(?:{_AMOUNT_NAMES})$", dtype_include="number")
        others: Any = make_column_selector(pattern=f"^(?!(?:{_AMOUNT_NAMES})$)", dtype_include="number")
        flagged: Any = make_column_selector()
    else:
        numeric, categorical = list(columns.numeric), list(columns.categorical)
        amounts = [c for c in columns.numeric if c in columns.amounts]
        others = [c for c in columns.numeric if c not in columns.amounts]
        flagged = columns.all

    if name == "T1":
        blocks = [
            ("numeriques", _numeric_steps(), numeric),
            ("categorielles", _categorical_steps(None), categorical),
        ]
    elif name == "T2":
        log_amounts = Pipeline(
            [
                ("log1p", FunctionTransformer(log1p_nonnegative, feature_names_out="one-to-one")),
                ("imputer", SimpleImputer(strategy="median")),
                ("scaler", StandardScaler()),
            ]
        )
        blocks = [
            ("montants", log_amounts, amounts),
            ("numeriques", _numeric_steps(), others),
            ("categorielles", _categorical_steps(RARE_MIN_FREQUENCY), categorical),
            ("manquants", MissingIndicator(features="missing-only", error_on_new=False), flagged),
        ]
    else:
        raise ValueError(f"Transformation inconnue : {name!r}. Valeurs permises : T1, T2.")
    return ColumnTransformer(blocks, remainder="drop", verbose_feature_names_out=True)


def _numeric_steps() -> Pipeline:
    """Numériques de T1 et T2 : médiane de l'entraînement, puis standardisation."""
    return Pipeline([("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())])


def _categorical_steps(min_frequency: float | None) -> Pipeline:
    """Catégorielles : modalité la plus fréquente, puis one-hot.

    Avec min_frequency (T2), les modalités rares sont regroupées dans une seule colonne.
    """
    if min_frequency is None:
        onehot = OneHotEncoder(handle_unknown="ignore", sparse_output=False)
    else:
        onehot = OneHotEncoder(
            handle_unknown="infrequent_if_exist", min_frequency=min_frequency, sparse_output=False
        )
    return Pipeline([("imputer", SimpleImputer(strategy="most_frequent")), ("onehot", onehot)])


def _model(spec: Mapping[str, Any], seed: int) -> Any:
    """Modèle du préréglage, avec ses model_params et la graine du protocole."""
    estimator, defaults = _MODELS[spec["model"]]
    try:
        return estimator(**{**defaults, **spec["model_params"], "random_state": seed})
    except TypeError as error:
        raise ValueError(f"model_params refusés par {spec['model']} : {error}") from None


def _column_roles(spec: Mapping[str, Any], contract: Mapping[str, Any]) -> _Columns | None:
    """Range les variables selon leur type dans le contrat, ou None si le contrat n'est pas typé.

    Les variables sont celles du préréglage (features), sinon toutes celles du contrat, dans
    cet ordre. Un montant est une variable numérique dont l'unité est dans AMOUNT_UNITS ou dont
    le nom est dans AMOUNT_COLUMNS.
    """
    entries = _contract_entries(contract)
    if not any(entry.get("type") is not None for entry in entries.values()):
        return None
    numeric, categorical, amounts = [], [], []
    for name in spec["features"] or list(entries):
        entry = entries.get(name, {})
        kind = str(entry.get("type") or "").strip().lower()
        if kind in NUMERIC_TYPES:
            numeric.append(name)
            unit = str(entry.get("unit") or "").strip().casefold()
            if unit in AMOUNT_UNITS or name in AMOUNT_COLUMNS:
                amounts.append(name)
        elif kind in CATEGORICAL_TYPES:
            categorical.append(name)
        else:
            raise ValueError(
                f"{name} : type {entry.get('type')!r} absent du contrat ou non pris en charge "
                "(numeric, integer ou categorical)."
            )
    return _Columns(numeric=numeric, categorical=categorical, amounts=amounts)


# ---------------------------------------------------------------------------------------
# Enchaînement
# ---------------------------------------------------------------------------------------
def _read_training_frame() -> pd.DataFrame:
    """Prêts lus quand run_pipeline() ne reçoit pas de DataFrame : la table d'entraînement.

    Elle est lue par src.data.read_training_frame() (D1). Si src.data ne fournit pas cette
    fonction (sur une branche sans D1), l'appel échoue : run_pipeline() n'entraîne jamais en
    silence sur des prêts factices. Une erreur levée à l'import de src.data (une dépendance
    de D1 absente, par exemple) ou par read_training_frame() (PostgreSQL injoignable, table
    vide) n'est pas masquée.

    Lève
        RuntimeError si src.data ne fournit pas read_training_frame().
    """
    from .. import data

    read_training_frame = getattr(data, "read_training_frame", None)
    if read_training_frame is None:
        raise RuntimeError(
            "run_pipeline() sans DataFrame lit la table d'entraînement avec "
            "src.data.read_training_frame() (D1), absente de src.data. Passez les prêts en "
            "argument, par exemple run_pipeline(make_synthetic_loans(1000, 42), \"rapide\") pour "
            "un essai sur des prêts factices."
        )
    return read_training_frame()


def _check_term(df: pd.DataFrame, cfg: Mapping[str, Any]) -> None:
    """Refuse les prêts dont la durée n'est pas celle du périmètre, si la colonne term est là.

    L'ingestion (D1) ne garde que les prêts de 36 mois. Un DataFrame passé directement peut en
    contenir d'autres (le fichier Kaggle lu à la main, par exemple). C'est toute la cellule qui
    est comparée à scope.term_months, pas seulement son premier nombre. Une durée passe si elle
    vaut exactement 36, en nombre (36 ou 36.0) ou en texte (" 36 months", "36 months" ou "36").
    36.5, "36 years" ou une durée manquante sont refusés.

    Lève
        ValueError si un prêt n'a pas la durée scope.term_months.
    """
    if TERM_COLUMN not in df.columns:
        return
    expected = int(cfg["scope"]["term_months"])
    values = df[TERM_COLUMN]
    as_number = pd.to_numeric(values, errors="coerce").eq(expected)
    as_text = values.astype(str).str.fullmatch(rf"\s*{expected}(?:\s*months)?\s*")
    right = as_number.to_numpy(dtype=bool, na_value=False) | as_text.to_numpy(dtype=bool, na_value=False)
    wrong = int((~right).sum())
    if wrong:
        raise ValueError(
            f"Colonne {TERM_COLUMN} : la durée n'est pas de {expected} mois (valeur autre ou "
            f"manquante) pour {wrong} des {len(df)} prêts. Le modèle ne couvre que les prêts de "
            f"{expected} mois : limitez les données au périmètre avant run_pipeline()."
        )


def _stable_order(frame: pd.DataFrame, cfg: Mapping[str, Any]) -> pd.DataFrame:
    """Trie les prêts sur la date d'octroi, puis sur toutes les autres colonnes.

    PostgreSQL ne garantit aucun ordre sans ORDER BY. Une fois triés, les mêmes prêts donnent
    les mêmes lignes dans le même ordre : la graine tire alors les mêmes prêts pour rapide, et
    les modèles qui tirent au hasard voient les lignes dans le même ordre. Deux lignes peuvent
    être à égalité sur toutes les colonnes, car clean() cherche les doublons avant de convertir
    les valeurs (deux revenus impossibles deviennent tous deux manquants). Elles sont alors
    identiques, et leur ordre ne change aucun résultat.
    """
    date = cfg["split"]["date_column"]
    keys = [date, *sorted(str(c) for c in frame.columns if c != date)]
    return frame.sort_values(keys, kind="mergesort", na_position="last", key=_sort_key)


def _sort_key(values: pd.Series) -> pd.Series:
    """Clé de tri d'une colonne : une colonne object, qui peut mêler les types, est triée en texte."""
    return values.astype(str) if values.dtype == object else values


def _default_probability(model: Pipeline, X: pd.DataFrame) -> np.ndarray:
    """Probabilité de défaut (classe 1) donnée par un modèle entraîné."""
    proba = model.predict_proba(X)
    classes = list(model.classes_)
    if 1 not in classes:
        return np.zeros(len(X))
    return proba[:, classes.index(1)]


def _labels(frame: pd.DataFrame, cfg: Mapping[str, Any], part: str) -> np.ndarray:
    """Cible de frame (0 ou 1), telle que clean() l'a construite.

    Lève
        ValueError si la colonne manque, ou si frame n'a qu'une classe : le modèle ne peut
        rien apprendre et la ROC-AUC n'est pas définie.
    """
    column = cfg["target"]["column"]
    if column not in frame.columns:
        raise ValueError(
            f"Colonne {column} absente : clean() la construit à partir de {cfg['target']['source']}."
        )
    y = frame[column].to_numpy(dtype=int)
    if np.unique(y).size < 2:
        raise ValueError(
            f"La cible n'a qu'une classe dans {part} ({len(y)} prêts) : le modèle ne peut rien "
            "apprendre et la ROC-AUC n'est pas définie. Vérifiez loan_status et les dates des prêts."
        )
    return y


def _profit(frame: pd.DataFrame, cfg: Mapping[str, Any]) -> np.ndarray | None:
    """Profit réalisé de chaque prêt s'il est accepté (total_pymnt - funded_amnt), ou None."""
    paid = cfg["business"]["paid_column"]
    amount = cfg["business"]["amount_column"]
    if paid in frame.columns and amount in frame.columns:
        return (frame[paid] - frame[amount]).to_numpy(dtype=float)
    return None


def _input_columns(contract: Mapping[str, Any], spec: Mapping[str, Any], data: pd.DataFrame) -> list[str]:
    """Colonnes d'entrée du modèle : features du préréglage, sinon variables du contrat.

    Le contrat vide, les colonnes réservées et les variables hors du contrat sont déjà refusés
    par _check_requested_columns(), avant clean(). Une colonne absente de data est refusée ici.

    Lève
        ValueError si une colonne demandée est absente des données.
    """
    names = list(spec["features"] or _contract_feature_names(contract))
    missing = [c for c in names if c not in data.columns]
    if missing:
        raise ValueError(f"Variables absentes des données : {', '.join(missing)}.")
    return names


def _check_requested_columns(
    spec: Mapping[str, Any], contract: Mapping[str, Any], cfg: Mapping[str, Any]
) -> None:
    """Contrôle les variables demandées par le contrat et par le préréglage.

    Le contrat doit lister des variables : sans lui, rien ne dit quelles colonnes sont connues
    au moment de la demande, et une colonne comme recoveries (connue seulement après l'octroi)
    pourrait entrer dans le modèle. Une colonne réservée (voir _reserved_columns) est refusée
    dans le contrat comme dans les features, quel que soit le préréglage. Les features doivent
    faire partie du contrat, puisque /predict ne reçoit que les variables du contrat.

    Lève
        ValueError si le contrat ne liste aucune variable, si une colonne réservée est
        demandée, ou si une feature est hors du contrat.
    """
    contract_names = _contract_feature_names(contract)
    if not contract_names:
        raise ValueError(
            "Contrat de données sans variables : run_pipeline() n'entraîne qu'avec un contrat qui "
            "liste les variables (contracts/features.yaml, tâche C1)."
        )
    features = list(spec["features"] or [])
    reserved = _reserved_columns(cfg, contract)
    refused = [c for c in dict.fromkeys([*contract_names, *features]) if c in reserved]
    if refused:
        raise ValueError(
            f"Colonnes interdites comme variables d'entrée : {', '.join(refused)} "
            "(cible, date, évaluation métier, hypothèse H3 ou colonnes interdites du contrat)."
        )
    outside = [c for c in features if c not in contract_names]
    if outside:
        raise ValueError(
            f"Variables hors du contrat de données : {', '.join(outside)}. "
            "/predict ne reçoit que les variables du contrat."
        )


def _reserved_columns(cfg: Mapping[str, Any], contract: Mapping[str, Any] | None = None) -> set[str]:
    """Colonnes qui ne sont jamais des variables d'entrée.

    La cible, la date et l'évaluation métier du protocole, les colonnes de l'hypothèse H3, et
    les colonnes des sections forbidden_columns et service_columns du contrat de données.
    """
    reserved = {
        cfg["target"]["column"],
        cfg["target"]["source"],
        cfg["split"]["date_column"],
        cfg["business"]["amount_column"],
        cfg["business"]["paid_column"],
        *_FORBIDDEN,
    }
    if contract:
        reserved |= _names_in(contract.get("forbidden_columns"))
        reserved |= _names_in(contract.get("service_columns"))
    return reserved


def _names_in(value: Any) -> set[str]:
    """Noms de colonnes d'une section du contrat : texte, liste, ou dictionnaire de listes."""
    if isinstance(value, str):
        return {value}
    if isinstance(value, Mapping):
        value = list(value.values())
    if isinstance(value, (list, tuple, set)):
        return {name for item in value for name in _names_in(item)}
    return set()


def _contract_entries(contract: Mapping[str, Any]) -> dict[str, Mapping[str, Any]]:
    """Variables du contrat, indexées par nom, dans l'ordre du contrat.

    Format de C1 : une clé features, liste d'entrées avec name, type (numeric, integer ou
    categorical), unit, etc. Un dictionnaire indexé par nom est aussi accepté.
    """
    features = contract.get("features") or []
    if isinstance(features, Mapping):
        items = [
            {"name": name, **spec} if isinstance(spec, Mapping) else {"name": name, "type": spec}
            for name, spec in features.items()
        ]
    else:
        items = [item for item in features if isinstance(item, Mapping) and "name" in item]
    return {str(item["name"]): item for item in items}


def _contract_feature_names(contract: Mapping[str, Any]) -> list[str]:
    """Noms des variables du contrat, dans l'ordre du contrat."""
    return list(_contract_entries(contract))
