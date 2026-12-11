"""Route POST /feedback, facultative. Contrat posé par C4, logique écrite par la tâche F1.

Le client indique s'il est d'accord (agree) ou non (disagree) avec la décision d'une
inférence réussie, désignée par l'inference_id que POST /predict lui a renvoyé. Le choix est
enregistré dans la colonne feedback de la table inferences, avec un commentaire facultatif
(colonne feedback_comment, 500 caractères au plus) ; un nouvel appel remplace l'avis et le
commentaire précédents. Le champ feedback n'accepte que agree ou disagree (422). Le commentaire
n'est jamais écrit dans les journaux de l'API : c'est un texte libre, qui peut contenir des
données personnelles.

Le feedback n'est jamais utilisé pour l'entraînement (décision d'équipe H14) : l'issue réelle
d'un prêt n'est connue qu'après 36 mois.
"""

import logging
from uuid import UUID

import psycopg
from fastapi import APIRouter

from src.api.errors import ApiError
from src.api.schemas import (
    ErrorCode,
    ErrorResponse,
    FeedbackRequest,
    FeedbackResponse,
    FeedbackValue,
)
from src.db.connection import DatabaseNotConfigured, connect
from src.db.inferences import save_feedback
from src.db.init_db import create_schema

logger = logging.getLogger("neuraxion.api")

NOT_FOUND_DETAIL = (
    "Aucune inférence réussie ne porte cet identifiant. "
    "Utilisez l'inference_id renvoyé par une réponse 200 de POST /predict."
)
DATABASE_UNAVAILABLE_DETAIL = (
    "La base de données ne répond pas : l'enregistrement du feedback n'a pas pu être confirmé. "
    "Réessayez dans quelques instants."
)

# Base injoignable ou non configurée, ou verrou non obtenu : le feedback n'est pas confirmé. Il
# peut exister si la connexion tombe pendant la validation de la transaction.
# LockNotAvailable (attente de verrou dépassée) en fait partie : c'est une OperationalError.
DATABASE_DOWN = (DatabaseNotConfigured, psycopg.OperationalError, psycopg.InterfaceError)
# Une ligne verrouillée par une autre transaction ne bloque pas la route (ni le pool de fils)
# plus longtemps : au-delà, 503.
FEEDBACK_LOCK_TIMEOUT = "2s"

router = APIRouter(tags=["inférence"])


def store_feedback(inference_id: UUID, value: FeedbackValue, comment: str | None = None) -> bool:
    """Enregistre le feedback et son commentaire ; renvoie False si aucune inférence réussie ne
    porte cet id.

    Si la table ou une colonne du feedback manque (base créée avant F1 et absente au démarrage,
    table supprimée depuis), le schéma est complété puis l'écriture est retentée une fois.
    Compléter le schéma demande d'être propriétaire de la table : avec les seuls droits de la
    route, create_schema() lève InsufficientPrivilege (réponse 500). L'attente d'une ligne
    verrouillée est bornée à FEEDBACK_LOCK_TIMEOUT (LockNotAvailable, réponse 503).

    Lève DatabaseNotConfigured ou psycopg.Error.
    """
    with connect() as connection:
        try:
            return _write(connection, inference_id, value, comment)
        except (psycopg.errors.UndefinedTable, psycopg.errors.UndefinedColumn):
            connection.rollback()
            create_schema(connection)
            return _write(connection, inference_id, value, comment)


def _write(connection: psycopg.Connection, inference_id: UUID, value: FeedbackValue, comment: str | None) -> bool:
    # SET LOCAL vaut pour la transaction ouverte par cette instruction, jusqu'au commit.
    connection.execute(f"SET LOCAL lock_timeout = '{FEEDBACK_LOCK_TIMEOUT}'")
    return save_feedback(inference_id, value, connection, comment=comment)


@router.post(
    "/feedback",
    response_model=FeedbackResponse,
    responses={
        404: {
            "model": ErrorResponse,
            "description": "Inférence inconnue, ou inférence en erreur (sans décision).",
        },
        422: {
            "model": ErrorResponse,
            "description": "Valeur de feedback non permise, commentaire trop long ou invalide, ou identifiant mal formé.",
        },
        500: {
            "model": ErrorResponse,
            "description": "Colonne du feedback absente et rôle sans droit pour la créer, ou erreur imprévue.",
        },
        503: {"model": ErrorResponse, "description": "Base de données indisponible ou ligne verrouillée."},
    },
    summary="Indiquer si l'on est d'accord avec la décision d'une inférence",
)
def feedback(payload: FeedbackRequest) -> FeedbackResponse:
    """Complète la ligne de l'inférence dans PostgreSQL avec agree ou disagree et le commentaire."""
    try:
        found = store_feedback(payload.inference_id, payload.feedback, payload.comment)
    except DATABASE_DOWN as error:
        # Sans ligne retrouvée, l'identifiant est celui du client : il n'est pas journalisé.
        logger.error(
            "Feedback non confirmé : base injoignable, non configurée ou verrou non obtenu (%s). Réponse 503.",
            type(error).__name__,
        )
        raise ApiError(503, ErrorCode.DATABASE_UNAVAILABLE, DATABASE_UNAVAILABLE_DETAIL) from None
    if not found:
        logger.info("Feedback refusé : aucune inférence réussie ne porte l'identifiant reçu.")
        raise ApiError(404, ErrorCode.NOT_FOUND, NOT_FOUND_DETAIL)
    # Ni la valeur choisie ni le commentaire ne sont journalisés, comme la décision dans
    # POST /predict ; le log ne dit même pas si un commentaire a été donné.
    logger.info("Feedback enregistré pour l'inférence %s.", payload.inference_id)
    return FeedbackResponse(inference_id=payload.inference_id, feedback=payload.feedback, comment=payload.comment)
