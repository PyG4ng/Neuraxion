"""Route POST /train (tâche A3) : entraîner un modèle et le promouvoir s'il atteint le seuil et bat le @champion.

Contrôles, dans cet ordre :

1. la clé X-API-Key (src/api/security.py) : 401 si elle manque, 403 si elle est fausse ou si
   TRAIN_API_KEY n'est pas configurée ;
2. la fonction train_and_promote(preset) du lot P3 (tâche R2, src/registry/promotion.py) :
   501 si le module est introuvable ou n'en fournit pas d'appelable ; R2 est livrée (#14),
   ce cas ne se produit plus sur dev ;
3. le corps : 422 pour un préréglage inconnu ;
4. un seul entraînement à la fois par processus : 409 TRAINING_IN_PROGRESS sinon.

Après ces contrôles, un NotImplementedError qui remonte de l'appel donne aussi 501 (c'était
le corps factice de C3, #60), quelle que soit son origine dans R2.

La route est synchrone : FastAPI l'exécute dans un fil de son pool, si bien qu'un entraînement
de plusieurs minutes ne bloque pas la boucle d'événements (/health et /predict continuent de
répondre). Le verrou est un threading.Lock pris sans attente et libéré à la fin de
l'entraînement, même si le client s'est déconnecté entre-temps.

Après une promotion, la route appelle app.state.reload_model(), posé par A2 (tâche #15) : une
fonction synchrone sans argument qui recharge le @champion et met à jour app.state.model_info.
Si elle manque, la réponse reste 200 (l'entraînement a réussi) et un avertissement est
journalisé ; si elle échoue, la réponse reste aussi 200 et l'erreur est journalisée.

Une BaseException levée par le code de R2 (sys.exit(), KeyboardInterrupt levée à la main dans
ce fil) est traitée comme une exception ordinaire : réponse au format commun, sans son message
dans les logs.
"""

import importlib
import inspect
import logging
import math
import threading
import time
from collections.abc import Callable, Mapping
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from pydantic import ValidationError
from starlette.datastructures import State
from starlette.exceptions import HTTPException

from src.api.errors import ApiError, _app_frames
from src.api.schemas import ErrorCode, ErrorResponse, TrainRequest, TrainResponse
from src.api.security import require_api_key

logger = logging.getLogger("neuraxion.api")

PROMOTION_MODULE = "src.registry.promotion"
PROMOTION_FUNCTION = "train_and_promote"
NOT_DELIVERED_DETAIL = (
    "L'entraînement n'est pas disponible dans ce déploiement : train_and_promote(preset) (tâche R2, "
    "src/registry/promotion.py) est introuvable ou a levé NotImplementedError."
)
IN_PROGRESS_DETAIL = "Un entraînement est déjà en cours. Réessayez quand il sera terminé."
FAILED_DETAIL = "Erreur interne pendant l'entraînement. Le détail est dans les logs du backend."
NON_CONFORMING_DETAIL = (
    "Erreur interne : le résultat de l'entraînement ne respecte pas le contrat de POST /train. "
    "Le détail est dans les logs du backend."
)

TrainAndPromote = Callable[[str], Any]

# champion_metric_value peut aussi valoir None : seul un nombre y est contrôlé.
FLOAT_FIELDS = ("metric_value", "promotion_threshold", "champion_metric_value", "decision_threshold")

_LOCKS_GUARD = threading.Lock()
_MISSING = object()

router = APIRouter(tags=["entraînement"])


def _log_base_exception(origin: str, error: BaseException) -> None:
    """Journalise une BaseException du code de R2 : son type et ses cadres dans src/, jamais son message."""
    logger.error("%s a levé %s : entraînement interrompu.\n%s", origin, type(error).__name__, _app_frames(error))


def get_train_and_promote() -> TrainAndPromote:
    """Adaptateur vers train_and_promote(preset) du lot P3, importée seulement à la demande.

    La fonction est résolue à chaque requête. R2 est livrée (#14) : le chargement du @champion
    au démarrage importe déjà src.registry, donc ce module et MLflow. La route répond 501 si le
    module est introuvable ou si train_and_promote n'y est pas appelable. train_and_promote
    retirée du fichier fait échouer l'import de src.registry (son __init__ l'importe) : 500 si
    c'est la requête qui fait la première tentative d'import, 501 ensuite (le module de R2,
    chargé, reste dans sys.modules sans la fonction). En production, le chargement du @champion
    fait cette première tentative au démarrage, sans réponse HTTP : la première requête reçoit
    déjà 501. Pour un autre nom retiré du paquet, voir « Raccord avec R2 » dans docs/api.md.
    Une dépendance qui manque au module donne une 500, avec ses cadres dans les logs. Les tests
    remplacent cet adaptateur par app.dependency_overrides.
    """
    try:
        module = importlib.import_module(PROMOTION_MODULE)
    except ModuleNotFoundError as error:
        if error.name not in {PROMOTION_MODULE, "src.registry"}:
            # Le nom d'un module n'est pas une donnée de la demande : il peut être journalisé.
            logger.error("Import de %s impossible : le module %s est introuvable.", PROMOTION_MODULE, error.name)
            raise
        logger.warning("POST /train (501) : %s est introuvable (tâche R2).", PROMOTION_MODULE)
        raise ApiError(501, ErrorCode.NOT_IMPLEMENTED, NOT_DELIVERED_DETAIL) from None
    except (ApiError, HTTPException) as error:
        # Une erreur HTTP venue de R2 ne choisit ni le statut ni le message renvoyés au client.
        raise _r2_http_error(f"L'import de {PROMOTION_MODULE}", error) from None
    except Exception:
        raise  # le middleware de A1 en fait une 500 au format commun
    except BaseException as error:  # noqa: BLE001 - sys.exit() pendant l'import du module, par exemple
        _log_base_exception(f"L'import de {PROMOTION_MODULE}", error)
        raise ApiError(500, ErrorCode.INTERNAL_ERROR, FAILED_DETAIL) from None
    function = getattr(module, PROMOTION_FUNCTION, None)
    if not callable(function):
        logger.warning(
            "POST /train (501) : %s ne fournit pas de %s appelable (tâche R2).", PROMOTION_MODULE, PROMOTION_FUNCTION
        )
        raise ApiError(501, ErrorCode.NOT_IMPLEMENTED, NOT_DELIVERED_DETAIL)
    return function


def training_lock(state: State) -> threading.Lock:
    """Verrou d'entraînement de l'application, créé au premier appel, sans risque de doublon."""
    with _LOCKS_GUARD:
        lock = getattr(state, "training_lock", None)
        if lock is None:
            lock = threading.Lock()
            state.training_lock = lock
        return lock


def to_response(result: Any) -> TrainResponse:
    """Résultat de train_and_promote converti en TrainResponse, ou ApiError 500 s'il n'est pas conforme.

    Le résultat peut être une TrainResponse, un dictionnaire ou un objet ayant les attributs
    du contrat. Seuls les champs du contrat sont lus : une information en plus est ignorée.
    """
    if inspect.isawaitable(result):
        if inspect.iscoroutine(result):
            result.close()
        logger.error("%s a renvoyé un objet asynchrone : elle doit être synchrone.", PROMOTION_FUNCTION)
        raise ApiError(500, ErrorCode.INTERNAL_ERROR, NON_CONFORMING_DETAIL)
    try:
        if isinstance(result, Mapping):
            values = {key: result.get(key, _MISSING) for key in TrainResponse.model_fields}
        else:
            values = {key: getattr(result, key, _MISSING) for key in TrainResponse.model_fields}
    except (ApiError, HTTPException) as error:
        # Un attribut de l'objet de R2 ne choisit pas non plus la réponse.
        raise _r2_http_error(f"La lecture du résultat de {PROMOTION_FUNCTION}", error) from None
    candidate = {key: value for key, value in values.items() if value is not _MISSING}
    try:
        response = TrainResponse.model_validate(candidate)
    except ValidationError as error:
        # Seuls les noms des champs du contrat sont journalisés, jamais les valeurs.
        fields = sorted({".".join(map(str, item["loc"])) or "(ensemble)" for item in error.errors()})
        logger.error(
            "%s a renvoyé un résultat non conforme à TrainResponse (%s) : %s.",
            PROMOTION_FUNCTION,
            type(result).__name__,
            ", ".join(fields),
        )
        raise ApiError(500, ErrorCode.INTERNAL_ERROR, NON_CONFORMING_DETAIL) from None
    # Le contrat accepte NaN et l'infini, que le JSON écrirait null : ils sont refusés ici.
    not_finite = [
        key for key in FLOAT_FIELDS if (value := getattr(response, key)) is not None and not math.isfinite(value)
    ]
    if not_finite:
        logger.error(
            "%s a renvoyé un résultat non conforme à TrainResponse (%s) : %s non fini.",
            PROMOTION_FUNCTION,
            type(result).__name__,
            ", ".join(not_finite),
        )
        raise ApiError(500, ErrorCode.INTERNAL_ERROR, NON_CONFORMING_DETAIL)
    return response


def _r2_http_error(where: str, error: Exception) -> ApiError:
    """500 commune pour une erreur HTTP levée par R2 : son type et ses cadres sont journalisés, jamais son message."""
    logger.error(
        "%s a levé une erreur HTTP (%s) : POST /train répond 500.\n%s", where, type(error).__name__, _app_frames(error)
    )
    return ApiError(500, ErrorCode.INTERNAL_ERROR, FAILED_DETAIL)


def _served_version(outcome: Any) -> tuple[Any, str]:
    """Version que reload_model dit servir, et son libellé pour le journal.

    None (rien n'est servi) donne (None, "aucun modèle"). Un objet dont la version ne se lit
    pas, ou ne se formate pas, donne (_MISSING, "une version illisible") et un message
    d'erreur. Ne lève jamais d'Exception.
    """
    if outcome is None:
        return None, "aucun modèle"
    try:
        served = outcome.version
        label = "aucun modèle" if served is None else f"version {served}"
    except Exception as error:  # noqa: BLE001 - une version illisible ne change pas la réponse
        logger.error("Version du modèle rechargé illisible (%s).", type(error).__name__)
        return _MISSING, "une version illisible"
    return served, label


def reload_served_model(state: State, promoted_version: str | None = None) -> bool:
    """Appelle app.state.reload_model() (A2). Renvoie True si le rechargement a réussi ; ne lève jamais.

    Avec promoted_version, le rechargement ne réussit que si /predict sert cette version : le
    rechargeur de A2 garde l'ancien modèle si le registre ne répond pas, et ne sert plus rien
    si le nouveau champion est incompatible. La route l'appelle dans son finally : une
    exception ici remplacerait la réponse de l'entraînement. Toute erreur imprévue, SystemExit
    et KeyboardInterrupt comprises, donne donc False ; la fonction tente de journaliser son
    type (« exception » si ce nom ne se lit pas), jamais son message.
    """
    try:
        return _reload_served_model(state, promoted_version)
    except BaseException as error:  # noqa: BLE001 - le statut de l'entraînement doit rester celui de la réponse
        try:
            name = type(error).__name__
        except BaseException:  # noqa: BLE001 - même le nom du type peut lever
            name = "exception"
        try:
            logger.error("Rechargement du modèle servi interrompu par une erreur imprévue (%s).", name)
        except BaseException:  # noqa: BLE001 - un journal en panne ne change pas la réponse
            pass
        return False


def _reload_served_model(state: State, promoted_version: str | None) -> bool:
    """Corps de reload_served_model, qui peut lever sur un rechargeur ou un résultat pathologique."""
    reload = getattr(state, "reload_model", None)
    if reload is None:
        logger.warning(
            "app.state.reload_model n'est pas défini (tâche A2) : /predict garde le modèle chargé au démarrage."
        )
        return False
    if not callable(reload):
        logger.warning("app.state.reload_model n'est pas une fonction : /predict garde le modèle précédent.")
        return False
    try:
        outcome = reload()
    except BaseException as error:  # noqa: BLE001 - l'entraînement a réussi : la réponse reste 200
        logger.error(
            "Rechargement du modèle servi en échec (%s) : /predict garde le modèle précédent.\n%s",
            type(error).__name__,
            _app_frames(error),
        )
        return False
    try:
        asynchronous = inspect.isawaitable(outcome)
        if asynchronous and inspect.iscoroutine(outcome):
            outcome.close()
    except Exception as error:  # noqa: BLE001 - un résultat inexploitable ne change pas la réponse
        logger.error("Résultat de app.state.reload_model inexploitable (%s).", type(error).__name__)
        return False
    if asynchronous:
        logger.warning("app.state.reload_model doit être synchrone : le modèle servi n'a pas été rechargé.")
        return False
    served, label = _served_version(outcome)
    if promoted_version is not None:
        if served is _MISSING or served != promoted_version:
            logger.error(
                "Version %s promue @champion, mais POST /predict sert %s : voir le chargement du modèle plus haut.",
                promoted_version,
                "aucun modèle (503)" if served is None else label,
            )
            return False
        logger.info("Modèle servi rechargé après l'entraînement.")
        return True
    # Rechargement par prudence (entraînement en échec ou résultat non conforme) : aucune
    # version n'est attendue, on dit seulement ce qui est servi.
    logger.info(
        "Modèle servi rechargé par prudence après l'entraînement : %s.",
        "aucun modèle servi (503)" if served is None else label,
    )
    return True


@router.post(
    "/train",
    response_model=TrainResponse,
    dependencies=[Depends(require_api_key)],
    responses={
        401: {"model": ErrorResponse, "description": "En-tête X-API-Key absent."},
        403: {"model": ErrorResponse, "description": "Clé fausse, ou clé non configurée sur le serveur."},
        409: {"model": ErrorResponse, "description": "Un entraînement est déjà en cours."},
        422: {"model": ErrorResponse, "description": "Préréglage inconnu."},
        500: {"model": ErrorResponse, "description": "Entraînement en échec ou résultat non conforme."},
        501: {"model": ErrorResponse, "description": "train_and_promote (tâche R2) introuvable ou a levé NotImplementedError."},
    },
    summary="Entraîner un modèle et le promouvoir s'il atteint le seuil, bat le @champion et a les variables du contrat",
)
def train(
    request: Request,
    train_and_promote: Annotated[TrainAndPromote, Depends(get_train_and_promote)],
    payload: TrainRequest | None = None,
) -> TrainResponse:
    """Entraîne avec le préréglage demandé, puis R2 promeut le modèle s'il atteint le seuil, fait
    mieux que le @champion en place et a les variables du contrat.

    Le corps est facultatif : sans corps, le préréglage est default. La réponse arrive à la
    fin de l'entraînement ; un second appel pendant ce temps reçoit 409.
    """
    preset = (payload or TrainRequest()).preset
    state = request.app.state
    lock = training_lock(state)
    if not lock.acquire(blocking=False):
        logger.info("POST /train refusé (409) : un entraînement est déjà en cours.")
        raise ApiError(409, ErrorCode.TRAINING_IN_PROGRESS, IN_PROGRESS_DETAIL)
    started = time.perf_counter()
    # L'alias @champion a pu bouger si l'entraînement échoue ou renvoie un résultat non
    # conforme : le modèle servi est alors rechargé aussi, par prudence.
    may_have_promoted = True
    promoted_version = None
    try:
        logger.info("Entraînement lancé (préréglage %s).", preset)
        try:
            result = train_and_promote(preset)
        except (ApiError, HTTPException) as error:
            raise _r2_http_error(PROMOTION_FUNCTION, error) from None
        except NotImplementedError:
            # Fonctionnalité absente du code déployé (c'était le corps factice de C3, #60).
            # Son message n'est pas journalisé, comme pour toute exception de R2.
            logger.warning(
                "POST /train (501) : %s a levé NotImplementedError (tâche R2).",
                PROMOTION_FUNCTION,
            )
            raise ApiError(501, ErrorCode.NOT_IMPLEMENTED, NOT_DELIVERED_DETAIL) from None
        except Exception:
            raise  # le middleware de A1 en fait une 500 au format commun
        except BaseException as error:  # noqa: BLE001 - traitée puis convertie en ApiError
            # sys.exit() dans le code d'entraînement ne doit pas sortir du format d'erreur commun.
            _log_base_exception(PROMOTION_FUNCTION, error)
            raise ApiError(500, ErrorCode.INTERNAL_ERROR, FAILED_DETAIL) from None
        response = to_response(result)
        may_have_promoted = response.promoted
        promoted_version = response.model_version if response.promoted else None
        elapsed = round(time.perf_counter() - started, 1)
        champion = (
            "aucun champion à battre"
            if response.champion_metric_value is None
            else f"champion {response.champion_metric_value:.4f}"
        )
        if response.promoted:
            logger.info(
                "Entraînement terminé en %s s (préréglage %s, run %r) : %r %.4f (seuil %.4f, %s), version %s promue @champion.",
                elapsed,
                preset,
                response.run_id,
                response.metric_name,
                response.metric_value,
                response.promotion_threshold,
                champion,
                response.model_version,
            )
        else:
            logger.info(
                "Entraînement terminé en %s s (préréglage %s, run %r) : %r %.4f (seuil %.4f, %s), modèle refusé, @champion inchangé.",
                elapsed,
                preset,
                response.run_id,
                response.metric_name,
                response.metric_value,
                response.promotion_threshold,
                champion,
            )
        return response
    finally:
        try:
            if may_have_promoted:
                reload_served_model(state, promoted_version)
        finally:
            lock.release()
