"""Chargement du modèle @champion, servi par POST /predict (tâche R1).

champion_metric() lit aussi sa ROC-AUC de validation, que train_and_promote() compare à celle
d'un nouveau modèle. Conventions : docs/conventions_mlflow.md.
"""

import logging
import math
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any

import mlflow
from mlflow import MlflowClient
from mlflow.exceptions import MlflowException
from mlflow.protos.databricks_pb2 import RESOURCE_DOES_NOT_EXIST, ErrorCode

from .conventions import (
    TAG_DUMMY,
    TAG_YES,
    VERSION_TAG_CONTRACT,
    VERSION_TAG_DECISION_THRESHOLD,
    VERSION_TAG_ROC_AUC,
    model_alias,
    model_name,
)

logger = logging.getLogger(__name__)

# Délai pour joindre le serveur MLflow, en secondes. Sans ce contrôle, quand le serveur ne
# répond pas, le client MLflow attend chaque requête, puis la réessaie : environ quatre minutes
# avec ses réglages par défaut, et le démarrage de l'API attendrait autant.
SERVER_TIMEOUT_S = 5.0


class InvalidChampionError(ValueError):
    """La version désignée par @champion ne peut pas être servie.

    load_champion() la lève si cette version n'a pas de seuil de décision valide, ou si son modèle
    ne donne pas ses variables d'entrée. L'API la traite comme un champion inservable : POST
    /predict répond 503, au lieu de servir une autre version que celle du registre.
    """


class UnreadableChampionMetricError(ValueError):
    """Le @champion en place n'a pas de ROC-AUC lisible, et ce n'est pas le modèle factice.

    champion_metric() la lève au lieu de laisser le seuil seul décider : sinon, un vrai champion
    dont le tag roc_auc_val manque ou a été mal saisi (0,6690 avec une virgule, par exemple)
    serait remplacé par n'importe quel modèle qui atteint le seuil. train_and_promote() lit le
    champion avant d'ouvrir le run : l'entraînement s'arrête sans run, sans version, et l'alias
    ne bouge pas.
    """


@dataclass(frozen=True)
class Champion:
    """Modèle servi, tel que le renvoie load_champion().

    C'est l'interface que contrôle src/api/served_model.py (A2).

    Attributs
        name : nom du modèle enregistré (MLFLOW_MODEL_NAME, credit-default par défaut).
        version : numéro de la version désignée par l'alias, en texte ("3"), jamais l'alias.
        model : pipeline scikit-learn chargé avec mlflow.sklearn.load_model. Il a
            predict_proba, et classes_ vaut [0, 1].
        decision_threshold : seuil de décision, lu dans le tag de version decision_threshold.
        features : variables d'entrée, dans l'ordre attendu par le modèle.
        contract_version : version du contrat de données de l'entraînement, lue dans le tag
            de version contract_version, ou None.
    """

    name: str
    version: str
    model: Any
    decision_threshold: float
    features: tuple[str, ...]
    contract_version: str | None


@dataclass(frozen=True)
class ChampionMetric:
    """ROC-AUC de validation du @champion en place, telle que la renvoie champion_metric().

    Attributs
        version : numéro de la version désignée par l'alias ("3").
        value : ROC-AUC sur la validation 2014, lue dans le tag de version roc_auc_val, ou None
            pour le modèle factice de scripts/register_dummy_model.py (tag factice=oui), qui n'en
            a pas.
    """

    version: str
    value: float | None


def load_champion() -> Champion | None:
    """Charge le modèle désigné par l'alias @champion.

    Résout l'alias model_alias() du modèle model_name() sur le serveur de MLFLOW_TRACKING_URI,
    lit les tags decision_threshold et contract_version de cette version, puis la charge avec
    mlflow.sklearn.load_model. Les variables sont celles que le modèle a vues à l'entraînement
    (feature_names_in_). L'API l'appelle à son démarrage et après chaque promotion, jamais
    pendant une requête.

    Renvoie
        Un Champion, ou None si le modèle enregistré ou l'alias n'existe pas encore.

    Lève
        InvalidChampionError si la version désignée ne peut pas être servie : tag
        decision_threshold absent ou hors de [0, 1], ou modèle qui ne donne pas ses variables.
        L'API répond alors 503.
        ConnectionError si le serveur MLflow ne répond pas en SERVER_TIMEOUT_S secondes, et
        l'exception de MLflow pour une autre erreur du serveur : panne passagère, l'API garde
        le modèle qu'elle servait déjà. Le client MLflow réessaie une erreur du serveur autant
        de fois que le permet MLFLOW_HTTP_REQUEST_MAX_RETRIES, réglée dans .env.example.
    """
    name, alias = model_name(), model_alias()
    version = champion_version()
    if version is None:
        logger.info("load_champion : pas de @%s pour le modèle %s.", alias, name)
        return None

    tags = MlflowClient().get_model_version(name, version).tags
    threshold = _decision_threshold(tags.get(VERSION_TAG_DECISION_THRESHOLD), name, version)
    # Chargement par numéro : si l'alias bouge entre-temps, modèle et tags restent ceux d'une
    # même version.
    model = mlflow.sklearn.load_model(f"models:/{name}/{version}")
    features = _features(model, name, version)
    logger.info(
        "load_champion : %s version %s chargée (@%s), seuil de décision %s.", name, version, alias, threshold
    )
    return Champion(
        name=name,
        version=version,
        model=model,
        decision_threshold=threshold,
        features=features,
        contract_version=tags.get(VERSION_TAG_CONTRACT),
    )


def champion_version() -> str | None:
    """Numéro de la version désignée par @champion ("3"), ou None s'il n'y a pas de champion.

    Ne charge pas le modèle. Sert à load_champion(), à champion_metric() et au script du modèle
    factice.

    Lève
        ConnectionError si le serveur MLflow ne répond pas, comme load_champion().
    """
    _check_server(mlflow.get_tracking_uri())
    name = model_name()
    try:
        registered = MlflowClient().get_registered_model(name)
    except MlflowException as error:
        if error.error_code == ErrorCode.Name(RESOURCE_DOES_NOT_EXIST):
            return None
        raise
    version = registered.aliases.get(model_alias())
    return None if version is None else str(version)


def champion_metric() -> ChampionMetric | None:
    """ROC-AUC de validation du @champion en place, celle qu'un nouveau modèle doit battre.

    Lit le tag roc_auc_val de la version désignée par l'alias, sans charger le modèle.
    train_and_promote() l'appelle juste avant de décider de la promotion.

    Renvoie
        None s'il n'y a pas de champion. Sinon un ChampionMetric. Son value vaut None seulement
        pour le modèle factice (tag factice=oui) sans tag roc_auc_val lisible : un avertissement
        est alors écrit dans les logs, et seul le seuil de promotion décide.

    Lève
        UnreadableChampionMetricError si un autre champion n'a pas de tag roc_auc_val lisible :
        absent, vide, pas un nombre (0,6690 avec une virgule), non fini ou hors de [0, 1]. Le
        message est aussi écrit dans les logs, puisque POST /train n'y écrit pas celui d'une
        exception.
        ConnectionError si le serveur MLflow ne répond pas, comme champion_version().
    """
    version = champion_version()
    if version is None:
        return None
    name, alias = model_name(), model_alias()
    tags = MlflowClient().get_model_version(name, version).tags
    raw = tags.get(VERSION_TAG_ROC_AUC)
    value = _validation_metric(raw)
    if value is not None:
        return ChampionMetric(version=version, value=value)
    if tags.get(TAG_DUMMY) == TAG_YES:
        logger.warning(
            "champion_metric : %s version %s (@%s) est le modèle factice, sans tag %s : "
            "seul le seuil de promotion décidera.",
            name, version, alias, VERSION_TAG_ROC_AUC,
        )
        return ChampionMetric(version=version, value=None)
    message = (
        f"{name} version {version} (@{alias}) n'a pas de tag {VERSION_TAG_ROC_AUC} lisible ({raw!r}) "
        f"et n'est pas le modèle factice : la ROC-AUC à battre est inconnue. Corriger ce tag dans "
        f"MLflow (un nombre entre 0 et 1, écrit avec un point), puis relancer l'entraînement."
    )
    logger.error("champion_metric : %s", message)
    raise UnreadableChampionMetricError(message)


def _validation_metric(raw: str | None) -> float | None:
    """ROC-AUC lue dans un tag de version : un nombre fini entre 0 et 1, sinon None."""
    if raw is None:
        return None
    try:
        value = float(raw)
    except ValueError:
        return None
    return value if math.isfinite(value) and 0 <= value <= 1 else None


def _check_server(tracking_uri: str) -> None:
    """Vérifie que le serveur MLflow répond, en SERVER_TIMEOUT_S secondes au plus.

    Une adresse qui n'est pas celle d'un serveur (base SQLite, dossier local) n'est pas
    contrôlée.
    """
    if not tracking_uri.startswith(("http://", "https://")):
        return
    # MLflow sert /health sans authentification : l'adresse n'a pas besoin de ses identifiants,
    # et le message d'erreur ne les montre pas.
    address = _strip_credentials(tracking_uri)
    try:
        with urllib.request.urlopen(f"{address.rstrip('/')}/health", timeout=SERVER_TIMEOUT_S):
            pass
    except OSError as error:  # URLError, HTTPError et délai dépassé en héritent
        raise ConnectionError(f"Serveur MLflow injoignable à {address} : {error}") from error


def _strip_credentials(uri: str) -> str:
    """L'adresse sans identifiant ni mot de passe : http://user:mdp@hôte:5000 donne http://hôte:5000."""
    parts = urllib.parse.urlsplit(uri)
    return parts._replace(netloc=parts.netloc.rpartition("@")[2]).geturl()


def _decision_threshold(raw: str | None, name: str, version: str) -> float:
    """Seuil de décision lu dans le tag de version : un nombre entre 0 et 1."""
    where = f"{name} version {version}"
    if raw is None:
        raise InvalidChampionError(
            f"{where} n'a pas de tag {VERSION_TAG_DECISION_THRESHOLD} : elle ne peut pas être servie."
        )
    try:
        threshold = float(raw)
    except ValueError:
        raise InvalidChampionError(f"Tag {VERSION_TAG_DECISION_THRESHOLD} illisible pour {where} : {raw!r}.") from None
    if not (math.isfinite(threshold) and 0 <= threshold <= 1):
        raise InvalidChampionError(f"Tag {VERSION_TAG_DECISION_THRESHOLD} hors de [0, 1] pour {where} : {raw!r}.")
    return threshold


def _features(model: Any, name: str, version: str) -> tuple[str, ...]:
    """Variables vues par le modèle à l'entraînement, dans leur ordre."""
    names = getattr(model, "feature_names_in_", None)
    if names is None:
        raise InvalidChampionError(
            f"{name} version {version} ne donne pas ses variables (feature_names_in_) : "
            "elle ne peut pas être servie."
        )
    return tuple(str(feature) for feature in names)
