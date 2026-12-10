"""Modèle servi par POST /predict : adaptateur autour de load_champion() (tâche A2).

load_champion() est livré par la tâche R1 (lot P3) dans src/registry/champion.py. Ce module
est le seul point de contact avec R1 :

- il importe src.registry.champion au moment du chargement, pas à l'import de l'API ;
- un module absent (R1 pas encore livré) compte comme « pas de champion », avec un
  avertissement clair dans les logs ;
- il contrôle ce que load_champion() renvoie et le transforme en ServedChampion.

Interface attendue de load_champion(), appelée sans argument (issue #8) : None s'il n'y a pas
de champion, sinon un objet (attributs) ou un dictionnaire (clés) qui fournit :

- model : le modèle chargé, avec predict_proba (par exemple mlflow.sklearn.load_model) ;
- version : la version résolue depuis l'alias, "3" ou 3 ;
- decision_threshold : le seuil de décision, entre 0 et 1 (tag decision_threshold) ;
- features (ou feature_names) : la liste des variables attendues par le modèle ;
- name (ou model_name), facultatif : sinon MLFLOW_MODEL_NAME, puis credit-default.

Les variables du modèle doivent être exactement celles du contrat de données ; l'ordre est
celui du modèle.
"""

import importlib
import inspect
import logging
import math
import numbers
import os
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

import numpy as np
import pandas as pd
from pydantic import ValidationError

from src.api.schemas import MODEL_VERSION_PATTERN, ModelInfo

logger = logging.getLogger("neuraxion.api")

CHAMPION_MODULE = "src.registry.champion"
UNSERVABLE_CHAMPION_DETAIL = (
    "R1 signale une version de @champion inservable (InvalidChampionError : seuil de décision "
    "absent ou invalide, ou variables du modèle introuvables)."
)
DEFAULT_MODEL_NAME = "credit-default"


class ChampionError(ValueError):
    """Ce que load_champion() renvoie ne peut pas être servi. Le message ne cite aucune donnée."""


class UnservableChampionError(ChampionError):
    """load_champion() a levé l'InvalidChampionError de R1 : la version désignée est inservable.

    Seule cette exception de load_champion() retire le modèle servi (503) ; toute autre est
    traitée comme une panne passagère. Le message est fixe : celui de R1 peut citer un tag brut.
    """


class ModelOutputError(ValueError):
    """Le modèle a renvoyé autre chose qu'une probabilité de défaut entre 0 et 1.

    Levée seulement par ce module, avec l'un des textes fixes de OUTPUT_PROBLEMS.
    """


class ModelFailure(RuntimeError):
    """predict_proba a levé une exception. Seul le type de cette exception est gardé."""

    def __init__(self, error_type: str) -> None:
        super().__init__(error_type)
        self.error_type = error_type


OUTPUT_SHAPE = "predict_proba doit renvoyer une ligne par demande et deux colonnes (classes 0 et 1)."
OUTPUT_NOT_REAL = "La probabilité renvoyée par le modèle n'est pas un nombre réel."
OUTPUT_RANGE = "La probabilité renvoyée par le modèle n'est pas entre 0 et 1."
OUTPUT_PROBLEMS = (OUTPUT_SHAPE, OUTPUT_NOT_REAL, OUTPUT_RANGE)

# Nom de type gardé dans error_message et les logs : un identifiant Python court, sinon générique.
TYPE_NAME_PATTERN = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")
GENERIC_ERROR_TYPE = "exception"


def error_type_name(error: BaseException) -> str:
    """Nom du type d'une exception, ou « exception » s'il n'est pas un identifiant court.

    Le nom d'une classe est choisi par le code qui la définit (le modèle, R1) : un texte libre
    n'entre ni dans error_message ni dans les logs.
    """
    name = type(error).__name__
    return name if TYPE_NAME_PATTERN.fullmatch(name) else GENERIC_ERROR_TYPE


def _in_unit_interval(value: numbers.Real | Decimal) -> bool:
    """Réel fini entre 0 et 1, comparé dans sa précision d'origine."""
    if isinstance(value, Decimal):
        return value.is_finite() and 0 <= value <= 1
    try:
        return math.isfinite(value) and 0 <= value <= 1
    except (TypeError, ValueError, OverflowError):
        return False


def _plain_row(row: Any) -> bool:
    """Ligne d'une sortie en liste : une ligne typée (tableau NumPy, Series) doit être de réels
    ou object, sans masque. np.asarray(..., dtype=object) convertirait sinon une durée en entier."""
    if isinstance(row, np.ma.MaskedArray):
        return False
    kind = getattr(getattr(row, "dtype", None), "kind", None)
    return kind is None or kind in "fiuO"


def _real_scores(scores: np.ndarray) -> np.ndarray:
    """Tableau de réels : un tableau object fait de réels (Decimal compris) est converti."""
    if scores.dtype == object:
        if not all(
            isinstance(value, numbers.Real | Decimal)
            and not isinstance(value, bool | np.bool_ | np.timedelta64 | np.datetime64)
            for value in scores.flat
        ):
            raise ModelOutputError(OUTPUT_NOT_REAL)
        # Bornes vérifiées avant la conversion, qui arrondirait 1.00000000000000000001 à 1.0.
        if not all(_in_unit_interval(value) for value in scores.flat):
            raise ModelOutputError(OUTPUT_RANGE)
        try:
            scores = scores.astype("float64")
        except (TypeError, ValueError, OverflowError, ArithmeticError):
            raise ModelOutputError(OUTPUT_NOT_REAL) from None
    # Réels seulement : un complexe perdrait sa partie imaginaire, un booléen n'est pas une probabilité.
    if scores.dtype.kind not in "fiu":
        raise ModelOutputError(OUTPUT_NOT_REAL)
    return scores


@dataclass(frozen=True)
class ServedChampion:
    """Modèle chargé une fois et gardé en mémoire, avec ce qui décrit sa décision."""

    model: Any
    name: str
    version: str
    decision_threshold: float
    features: tuple[str, ...]
    categorical: frozenset[str]
    positive_column: int

    @property
    def info(self) -> ModelInfo:
        return ModelInfo(name=self.name, version=self.version, decision_threshold=self.decision_threshold)

    def frame(self, input_data: Mapping[str, Any]) -> pd.DataFrame:
        """Une ligne, colonnes dans l'ordre du modèle. Valeur absente : NaN.

        Les variables catégorielles sont de type object, les autres float64, que la valeur
        soit renseignée ou non : le type d'une colonne ne dépend pas de la demande.
        """
        columns = {}
        for name in self.features:
            value = input_data.get(name)
            if name in self.categorical:
                columns[name] = pd.Series([np.nan if value is None else value], dtype=object)
            else:
                columns[name] = pd.Series([np.nan if value is None else value], dtype="float64")
        return pd.DataFrame(columns)

    def default_probability(self, input_data: Mapping[str, Any]) -> float:
        """Probabilité de défaut (classe 1).

        Lève ModelFailure si predict_proba lève une exception (quelle qu'elle soit, même une
        ModelOutputError), ModelOutputError si sa sortie est inexploitable.
        """
        frame = self.frame(input_data)
        try:
            raw = self.model.predict_proba(frame)
        except Exception as error:  # noqa: BLE001 - seul le type est gardé, jamais le message
            raise ModelFailure(error_type_name(error)) from None
        if isinstance(raw, np.ma.MaskedArray) or (isinstance(raw, list | tuple) and not all(map(_plain_row, raw))):
            # np.all ignorerait les cases masquées : une seule probabilité validerait la ligne.
            raise ModelOutputError(OUTPUT_NOT_REAL)
        try:
            # Hors tableau NumPy (liste, DataFrame...), lecture en object : sinon np.asarray
            # convertirait sans bruit un booléen Python en 1.0 avant le contrôle des réels.
            scores = raw if isinstance(raw, np.ndarray) else np.asarray(raw, dtype=object)
        except Exception:  # noqa: BLE001 - sortie que numpy ne sait pas lire
            raise ModelOutputError(OUTPUT_NOT_REAL) from None
        if scores.shape != (1, 2):
            raise ModelOutputError(OUTPUT_SHAPE)
        scores = _real_scores(scores)
        # Les deux colonnes sont contrôlées : un NaN dans la classe 0 trahit une sortie fausse.
        if not np.all(np.isfinite(scores)) or not np.all((scores >= 0) & (scores <= 1)):
            raise ModelOutputError(OUTPUT_RANGE)
        value = float(scores[0, self.positive_column])
        return value

    def decide(self, probability: float) -> str:
        """reject si la probabilité atteint le seuil, sinon approve (docs/api.md)."""
        return "reject" if probability >= self.decision_threshold else "approve"


def load_champion_from_registry() -> Any:
    """Appelle load_champion() de R1. None si le module n'existe pas encore."""
    try:
        module = importlib.import_module(CHAMPION_MODULE)
    except ModuleNotFoundError as error:
        # Seule l'absence du module lui-même vaut « pas de champion » ; une dépendance absente
        # à l'intérieur de R1 (mlflow, par exemple) reste une erreur de chargement.
        if error.name not in (CHAMPION_MODULE, "src.registry"):
            raise
        logger.warning(
            "Module %s introuvable (tâche R1 non livrée) : aucun modèle n'est servi, "
            "POST /predict répond 503.",
            CHAMPION_MODULE,
        )
        return None
    invalid = getattr(module, "InvalidChampionError", None)
    if not (isinstance(invalid, type) and issubclass(invalid, Exception)):
        # R1 sans InvalidChampionError : toute exception reste une panne passagère.
        return module.load_champion()
    try:
        return module.load_champion()
    except invalid:
        pass
    # Levée hors du bloc except : l'exception de R1, dont le message peut citer un tag brut,
    # n'est attachée ni comme cause ni comme contexte. from None masque en plus une exception
    # que l'appelant traiterait déjà (relance depuis son propre except) dans les traces.
    raise UnservableChampionError(UNSERVABLE_CHAMPION_DETAIL) from None


def _read(champion: Any, *names: str) -> Any:
    """Premier attribut (ou première clé) renseigné parmi names, sinon None."""
    for name in names:
        value = champion.get(name) if isinstance(champion, Mapping) else getattr(champion, name, None)
        if value is not None:
            return value
    return None


def _version(value: Any) -> str:
    if isinstance(value, bool | np.bool_) or not isinstance(value, str | numbers.Integral):
        raise ChampionError("version doit être un entier ou un texte (\"3\").")
    text = str(int(value)) if isinstance(value, numbers.Integral) else value.strip()
    if not re.fullmatch(MODEL_VERSION_PATTERN, text):
        raise ChampionError("version doit être un entier positif (\"3\"), jamais l'alias.")
    return text


def _threshold(value: Any) -> float:
    if isinstance(value, bool | np.bool_):
        raise ChampionError("decision_threshold doit être un nombre entre 0 et 1.")
    try:
        threshold = float(value)
    except (TypeError, ValueError, OverflowError) as error:
        raise ChampionError("decision_threshold doit être un nombre entre 0 et 1.") from error
    if not math.isfinite(threshold) or not 0 <= threshold <= 1:
        raise ChampionError("decision_threshold doit être un nombre entre 0 et 1.")
    return threshold


def _features(value: Any, expected: Iterable[str]) -> tuple[str, ...]:
    # Une séquence ordonnée : un dictionnaire ou un ensemble ne fixe pas l'ordre des colonnes.
    if not isinstance(value, list | tuple | np.ndarray | pd.Index) or getattr(value, "ndim", 1) != 1:
        raise ChampionError("features doit être une liste de noms de variables.")
    features = tuple(value)
    if not features or not all(isinstance(name, str) for name in features):
        raise ChampionError("features doit être une liste non vide de noms de variables.")
    if len(set(features)) != len(features):
        raise ChampionError("features contient deux fois la même variable.")
    expected = set(expected)
    missing, extra = sorted(expected - set(features)), sorted(set(features) - expected)
    if missing or extra:
        # Ces noms viennent du contrat et du registre, jamais d'une demande.
        parts = []
        if missing:
            parts.append(f"absentes du modèle : {', '.join(missing)}")
        if extra:
            parts.append(f"absentes du contrat : {', '.join(extra)}")
        raise ChampionError("Variables du modèle différentes du contrat de données (" + " ; ".join(parts) + ").")
    return features


def _positive_column(model: Any) -> int:
    """Colonne de predict_proba qui correspond à la classe 1 (défaut)."""
    if not callable(getattr(model, "predict_proba", None)):
        raise ChampionError("Le modèle doit exposer predict_proba (par exemple mlflow.sklearn.load_model).")
    classes = getattr(model, "classes_", None)
    if classes is None:
        # Sans classes_, rien ne dit quelle colonne est le défaut : une probabilité inversée
        # passerait sans alerte.
        raise ChampionError("Le modèle doit exposer classes_, pour situer la classe 1 (défaut) dans predict_proba.")
    classes = np.asarray(classes)
    # Exactement deux classes, 0 et 1, sur une dimension : avec une troisième, la colonne de la
    # classe 1 ne serait plus la probabilité de défaut.
    labels = list(classes) if classes.ndim == 1 else []
    numbers_only = all(isinstance(label, numbers.Real | np.bool_) for label in labels)
    if len(labels) != 2 or not numbers_only or sorted(labels) != [0, 1]:
        raise ChampionError("classes_ du modèle doit contenir exactement 0 et 1 (1 pour le défaut).")
    return 0 if labels[0] == 1 else 1


def to_served_model(champion: Any, expected_features: Iterable[str], categorical: Iterable[str]) -> ServedChampion:
    """Contrôle ce que load_champion() renvoie. Lève ChampionError s'il ne peut pas être servi."""
    model = _read(champion, "model")
    if model is None:
        raise ChampionError("load_champion() n'a pas fourni de modèle (attribut model).")
    name = _read(champion, "name", "model_name") or os.environ.get("MLFLOW_MODEL_NAME") or DEFAULT_MODEL_NAME
    if not isinstance(name, str) or not name.strip():
        raise ChampionError("Le nom du modèle doit être un texte non vide.")
    served = ServedChampion(
        model=model,
        name=name.strip(),
        version=_version(_read(champion, "version", "model_version")),
        decision_threshold=_threshold(_read(champion, "decision_threshold")),
        features=_features(_read(champion, "features", "feature_names"), expected_features),
        categorical=frozenset(categorical),
        positive_column=_positive_column(model),
    )
    try:
        served.info  # noqa: B018 - même contrôle que /health
    except ValidationError as error:
        raise ChampionError("Description du modèle invalide (nom, version ou seuil).") from error
    return served


def adapt_champion(
    champion: Any, expected_features: Iterable[str], categorical: Iterable[str]
) -> ServedChampion | None:
    """Transforme ce que load_champion() a renvoyé. None s'il n'y a pas de champion.

    Lève ChampionError si ce résultat ne peut pas être servi, quelle que soit la cause
    (contrôle de l'interface ou erreur imprévue pendant l'adaptation, dont seul le type est
    gardé). Les exceptions levées par load_champion() lui-même ne passent pas par ici.
    """
    if inspect.isawaitable(champion):
        if inspect.iscoroutine(champion):
            champion.close()
        raise ChampionError("load_champion() doit être une fonction synchrone.")
    if champion is None:
        return None
    try:
        return to_served_model(champion, expected_features, categorical)
    except ChampionError:
        raise
    except Exception as error:  # noqa: BLE001 - résultat de R1 inexploitable : seul le type est gardé
        raise ChampionError(f"Résultat de load_champion() inexploitable ({error_type_name(error)}).") from None
