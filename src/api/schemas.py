"""Contrat de l'API (C4) : modèles Pydantic des requêtes, des réponses et des erreurs.

Le contrat est expliqué, avec un exemple par route, dans docs/api.md. Les noms des champs
suivent le plan de l'équipe : promotion_threshold et decision_threshold restent distincts.
La requête de POST /predict n'est pas écrite ici à la main : build_request_model() la
construit à partir du contrat de données (contracts/features.yaml, lot P1).
"""

from enum import StrEnum
import math
import re
from typing import Annotated, Any, Literal
from uuid import UUID

import annotated_types
from pydantic import (
    AfterValidator,
    AllowInfNan,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    Strict,
    TypeAdapter,
    ValidationError,
    WithJsonSchema,
    create_model,
    model_validator,
)
from pydantic_core import PydanticCustomError

Decision = Literal["approve", "reject"]
Preset = Literal["default", "rapide", "faible"]
FeedbackValue = Literal["agree", "disagree"]
# Taille maximale du commentaire de POST /feedback, comme la zone de texte de l'interface.
FEEDBACK_COMMENT_MAX = 500

FEATURE_TYPES = ("numeric", "integer", "categorical")
FEATURE_NAME_PATTERN = re.compile(r"[A-Za-z][A-Za-z0-9_]*")
MAX_EXACT_INTEGER = 2**53

# Une version du Model Registry est un entier positif écrit en texte ("1", "2"...), jamais l'alias.
MODEL_VERSION_PATTERN = r"^[1-9][0-9]*$"


class ErrorCode(StrEnum):
    """Codes machine du format d'erreur commun, avec le statut HTTP qui les accompagne."""

    VALIDATION_ERROR = "VALIDATION_ERROR"  # 422
    BAD_REQUEST = "BAD_REQUEST"  # 400
    UNAUTHORIZED = "UNAUTHORIZED"  # 401
    FORBIDDEN = "FORBIDDEN"  # 403
    NOT_FOUND = "NOT_FOUND"  # 404
    METHOD_NOT_ALLOWED = "METHOD_NOT_ALLOWED"  # 405
    TRAINING_IN_PROGRESS = "TRAINING_IN_PROGRESS"  # 409
    PAYLOAD_TOO_LARGE = "PAYLOAD_TOO_LARGE"  # 413
    INTERNAL_ERROR = "INTERNAL_ERROR"  # 500
    NOT_IMPLEMENTED = "NOT_IMPLEMENTED"  # 501
    MODEL_UNAVAILABLE = "MODEL_UNAVAILABLE"  # 503
    DATABASE_UNAVAILABLE = "DATABASE_UNAVAILABLE"  # 503


class _Contract(BaseModel):
    """Base des modèles du contrat : tout champ inconnu est refusé."""

    model_config = ConfigDict(extra="forbid")


class FieldError(_Contract):
    """Un champ refusé par la validation et la raison du refus."""

    field: str
    message: str


class ErrorResponse(_Contract):
    """Format commun à toutes les erreurs de l'API."""

    detail: str = Field(description="Message compréhensible par une personne.")
    code: ErrorCode = Field(description="Code stable, à tester côté client plutôt que le message.")
    errors: list[FieldError] | None = Field(
        default=None, description="Champs refusés, seulement pour VALIDATION_ERROR."
    )

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "detail": "Aucun modèle validé n'est disponible. Lancez POST /train ou consultez les logs du backend.",
                    "code": "MODEL_UNAVAILABLE",
                    "errors": None,
                }
            ]
        }
    )

    @model_validator(mode="after")
    def _field_errors_only_for_validation(self) -> "ErrorResponse":
        if self.errors is not None and self.code != ErrorCode.VALIDATION_ERROR:
            raise ValueError("errors n'est rempli que pour VALIDATION_ERROR.")
        return self

    @classmethod
    def not_implemented(cls, route: str, task: str) -> "ErrorResponse":
        """Réponse des routes encore vides : elle nomme la tâche qui les remplira."""
        return cls(
            detail=f"{route} n'est pas encore implémenté (tâche {task}).",
            code=ErrorCode.NOT_IMPLEMENTED,
        )


class PredictResponse(_Contract):
    """Réponse de POST /predict : la prédiction et de quoi retrouver l'inférence en base."""

    inference_id: UUID = Field(description="Identifiant de la ligne créée dans la table inferences.")
    created_at: AwareDatetime = Field(description="Horodatage de la réception de la requête, avec fuseau.")
    default_probability: float = Field(ge=0, le=1, description="Probabilité de défaut du prêt.")
    decision: Decision = Field(description="reject si default_probability >= decision_threshold.")
    decision_threshold: float = Field(ge=0, le=1, description="Seuil de décision du modèle servi.")
    model_name: str = Field(description="Modèle enregistré dans MLflow, par exemple credit-default.")
    model_version: str = Field(
        pattern=MODEL_VERSION_PATTERN, description="Version résolue depuis l'alias @champion."
    )

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "inference_id": "6f1c2a7e-3b4d-4c8a-9e21-5d7f0a1b2c3d",
                    "created_at": "2026-11-27T10:15:42.120000+01:00",
                    "default_probability": 0.23,
                    "decision": "approve",
                    "decision_threshold": 0.31,
                    "model_name": "credit-default",
                    "model_version": "3",
                }
            ]
        }
    )

    @model_validator(mode="after")
    def _decision_follows_threshold(self) -> "PredictResponse":
        expected = "reject" if self.default_probability >= self.decision_threshold else "approve"
        if self.decision != expected:
            raise ValueError(f"decision doit valoir {expected} pour cette probabilité et ce seuil.")
        return self


class TrainRequest(_Contract):
    """Corps de POST /train : le préréglage d'entraînement (config/training.yaml)."""

    preset: Preset = Field(default="default", description="default, rapide ou faible.")

    model_config = ConfigDict(json_schema_extra={"examples": [{"preset": "rapide"}]})


class TrainResponse(_Contract):
    """Réponse de POST /train : le run MLflow, sa métrique et la décision de promotion."""

    status: Literal["promoted", "rejected"] = Field(description="Issue de l'entraînement.")
    run_id: str = Field(description="Identifiant du run MLflow.")
    metric_name: str = Field(description="Métrique de promotion, roc_auc dans le protocole.")
    metric_value: float = Field(description="Valeur obtenue sur la validation.")
    promotion_threshold: float = Field(description="Seuil de promotion lu dans config/training.yaml.")
    champion_metric_value: float | None = Field(
        description=(
            "Métrique du @champion en place au moment de la décision, à battre strictement ; null s'il "
            "n'y en avait pas, ou si c'était le modèle factice, qui n'a pas de tag roc_auc_val."
        )
    )
    promoted: bool = Field(description="Vrai si le modèle est devenu @champion.")
    model_version: str | None = Field(
        pattern=MODEL_VERSION_PATTERN, description="Nouvelle version si promue, sinon null."
    )
    decision_threshold: float = Field(ge=0, le=1, description="Seuil de décision choisi sur la validation.")

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "status": "promoted",
                    "run_id": "a1b2c3d4e5f60718293a4b5c6d7e8f90",
                    "metric_name": "roc_auc",
                    "metric_value": 0.71,
                    "promotion_threshold": 0.65,
                    "champion_metric_value": 0.69,
                    "promoted": True,
                    "model_version": "4",
                    "decision_threshold": 0.29,
                },
                {
                    "status": "rejected",
                    "run_id": "0f9e8d7c6b5a49382716f5e4d3c2b1a0",
                    "metric_name": "roc_auc",
                    "metric_value": 0.58,
                    "promotion_threshold": 0.65,
                    "champion_metric_value": 0.69,
                    "promoted": False,
                    "model_version": None,
                    "decision_threshold": 0.5,
                },
            ]
        }
    )

    @model_validator(mode="after")
    def _promotion_is_consistent(self) -> "TrainResponse":
        if self.promoted != (self.status == "promoted"):
            raise ValueError("status et promoted doivent concorder.")
        if self.promoted != (self.model_version is not None):
            raise ValueError("model_version est renseigné si et seulement si le modèle est promu.")
        return self


class ModelInfo(_Contract):
    """Modèle actuellement servi."""

    name: str
    version: str = Field(pattern=MODEL_VERSION_PATTERN)
    decision_threshold: float = Field(ge=0, le=1)


class HealthResponse(_Contract):
    """Réponse de GET /health. model vaut null tant qu'aucun modèle n'est promu."""

    status: Literal["ok", "degraded"] = Field(description="degraded si la base ou le modèle manque.")
    database: Literal["ok", "unavailable"]
    model: ModelInfo | None

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "status": "ok",
                    "database": "ok",
                    "model": {"name": "credit-default", "version": "3", "decision_threshold": 0.31},
                },
                {"status": "degraded", "database": "ok", "model": None},
            ]
        }
    )

    @model_validator(mode="after")
    def _status_matches_dependencies(self) -> "HealthResponse":
        healthy = self.database == "ok" and self.model is not None
        if (self.status == "ok") != healthy:
            raise ValueError("status vaut ok si et seulement si la base répond et un modèle est chargé.")
        return self


class SchemaResponse(_Contract):
    """Réponse de GET /schema (tâche A1) : de quoi générer le formulaire de l'interface."""

    contract_version: str = Field(description="Version du contrat de données (contracts/features.yaml).")
    request_schema: dict[str, Any] = Field(
        description="JSON Schema de la requête de POST /predict, produit par build_request_model()."
    )
    examples: dict[str, dict[str, Any]] = Field(
        description="Demandes complètes et valides (contracts/examples.json), par nom de profil."
    )


def _feedback_comment(value: str) -> str | None:
    """Validateur du commentaire de POST /feedback : sans espaces autour, None s'il est vide.

    Le caractère NUL, que PostgreSQL ne sait pas stocker, est refusé (string_unicode) sans que
    l'erreur cite le texte reçu. La longueur est bornée avant, par max_length (string_too_long).
    """
    if "\x00" in value:
        raise PydanticCustomError("string_unicode", "doit être une chaîne de caractères valide")
    return value.strip() or None


FeedbackComment = Annotated[
    str, Field(strict=True, max_length=FEEDBACK_COMMENT_MAX), AfterValidator(_feedback_comment)
]

FEEDBACK_EXAMPLE = {
    "inference_id": "6f1c2a7e-3b4d-4c8a-9e21-5d7f0a1b2c3d",
    "feedback": "disagree",
    "comment": "Revenus stables depuis dix ans : le refus paraît sévère.",
}


class FeedbackRequest(_Contract):
    """Corps de POST /feedback (facultatif, tâche F1) : un choix fermé, avec un commentaire facultatif."""

    inference_id: UUID
    feedback: FeedbackValue
    comment: FeedbackComment | None = Field(
        default=None,
        description=(
            f"Commentaire facultatif, {FEEDBACK_COMMENT_MAX} caractères au plus. Les espaces de début "
            "et de fin sont retirés ; vide, fait d'espaces ou absent, il vaut null. Jamais journalisé."
        ),
    )

    model_config = ConfigDict(json_schema_extra={"examples": [FEEDBACK_EXAMPLE]})


class FeedbackResponse(_Contract):
    """Réponse de POST /feedback : l'inférence complétée, commentaire enregistré compris."""

    inference_id: UUID
    feedback: FeedbackValue
    comment: str | None = Field(description="Commentaire enregistré (sans espaces autour), ou null.")

    model_config = ConfigDict(json_schema_extra={"examples": [FEEDBACK_EXAMPLE]})


def build_request_model(contract: dict[str, Any], name: str = "PredictRequest") -> type[BaseModel]:
    """Construit le modèle de requête de POST /predict à partir du contrat de données.

    Format attendu pour chaque entrée de contract["features"] (hypothèse à confirmer avec P1
    à la revue C6) : name et type (numeric, integer ou categorical) obligatoires ; min, max,
    allowed (valeurs permises), required (vrai par défaut), label, unit et example facultatifs.
    Un champ facultatif absent vaut None. Le modèle produit refuse les champs inconnus.

    Paramètres
        contract : contrat déjà lu, par exemple par src.api.main.load_contract().
        name : nom du modèle produit, visible dans le schéma OpenAPI.

    Renvoie
        Une classe Pydantic, à utiliser comme corps de la route.

    Lève
        ValueError si le contrat est vide ou mal formé, si un nom est répété ou si un type est inconnu.
    """
    if not isinstance(contract, dict):
        raise ValueError("Le contrat doit être un dictionnaire YAML avec une clé features.")
    features = contract.get("features")
    if not features or not isinstance(features, list):
        raise ValueError("Le contrat ne déclare aucune variable (clé features, une liste).")

    fields: dict[str, Any] = {}
    for position, feature in enumerate(features, start=1):
        if not isinstance(feature, dict) or not feature.get("name") or not feature.get("type"):
            raise ValueError(f"Variable n° {position} du contrat sans name ou sans type.")
        feature_name = feature["name"]
        if (
            not isinstance(feature_name, str)
            or not FEATURE_NAME_PATTERN.fullmatch(feature_name)
            or feature_name.startswith("model_")
        ):
            raise ValueError(
                f"Nom de variable invalide : {feature_name!r} (lettres, chiffres et _, "
                "commence par une lettre, ne commence pas par model_)."
            )
        if feature_name in fields:
            raise ValueError(f"Variable déclarée deux fois dans le contrat : {feature_name}.")
        fields[feature_name] = _field_definition(feature)

    return create_model(name, __config__=ConfigDict(extra="forbid"), **fields)


def _is_number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _value_matches(kind: str, value: Any) -> bool:
    if kind == "categorical":
        return isinstance(value, str)
    if kind == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    return _is_number(value)


def _without_nul(value: str) -> str:
    """Validateur : texte sans caractère NUL (erreur string_unicode, sans la valeur)."""
    if "\x00" in value:
        raise PydanticCustomError("string_unicode", "doit être une chaîne de caractères valide")
    return value


def _exact_integer(value: int) -> int:
    """Validateur : entier représentable exactement en float64 (bornes ±2**53)."""
    if value > MAX_EXACT_INTEGER:
        raise PydanticCustomError("less_than_equal", "trop grand", {"le": MAX_EXACT_INTEGER})
    if value < -MAX_EXACT_INTEGER:
        raise PydanticCustomError("greater_than_equal", "trop petit", {"ge": -MAX_EXACT_INTEGER})
    return value


def _member_of(allowed: list[Any]) -> Any:
    """Validateur : la valeur fait partie de la liste du contrat (erreur de type not_allowed)."""
    listed = ", ".join(map(str, allowed))

    def check(value: Any) -> Any:
        if value not in allowed:
            raise PydanticCustomError(
                "not_allowed", "valeur non permise, valeurs possibles : {allowed}", {"allowed": listed}
            )
        return value

    return AfterValidator(check)


def _field_definition(feature: dict[str, Any]) -> tuple[Any, Any]:
    """Type Python et contraintes Pydantic d'une variable du contrat (déjà nommée)."""
    name = feature["name"]
    kind = feature["type"]
    if kind not in FEATURE_TYPES:
        raise ValueError(f"Type inconnu pour {name} : {kind} (attendu : {', '.join(FEATURE_TYPES)}).")

    for key in ("min", "max"):
        bound = feature.get(key)
        if bound is None:
            continue
        if kind == "categorical" or not _is_number(bound):
            raise ValueError(f"{name} : {key} doit être un nombre, et seulement pour numeric ou integer.")
        if not math.isfinite(bound):
            raise ValueError(f"{name} : {key} doit être un nombre fini.")
        if kind == "integer" and not isinstance(bound, int):
            raise ValueError(f"{name} : {key} doit être un entier pour une variable integer.")
    low, high = feature.get("min"), feature.get("max")
    if low is not None and high is not None and low > high:
        raise ValueError(f"{name} : min est supérieur à max.")

    allowed = feature.get("allowed")
    if allowed is not None:
        if not isinstance(allowed, list) or not allowed:
            raise ValueError(f"{name} : allowed doit être une liste non vide.")
        if not all(_value_matches(kind, value) for value in allowed):
            raise ValueError(f"{name} : une valeur de allowed ne correspond pas au type {kind}.")
        if kind != "categorical" and not all(math.isfinite(value) for value in allowed):
            raise ValueError(f"{name} : allowed ne contient que des nombres finis.")
        if kind != "categorical" and any(isinstance(value, int) and abs(value) > MAX_EXACT_INTEGER for value in allowed):
            # Le modèle reçoit des float64 : au-delà de 2**53, deux entiers se confondent.
            raise ValueError(f"{name} : une valeur de allowed est trop grande pour être comparée sans perte.")
        if kind == "categorical" and any("\x00" in value for value in allowed):
            # PostgreSQL refuse le caractère NUL dans un jsonb : la valeur ne pourrait pas être enregistrée.
            raise ValueError(f"{name} : une valeur de allowed contient le caractère NUL.")
        if any((low is not None and value < low) or (high is not None and value > high) for value in allowed):
            raise ValueError(f"{name} : une valeur de allowed sort des bornes min et max.")
        if len(set(allowed)) != len(allowed):
            raise ValueError(f"{name} : allowed contient deux fois la même valeur.")

    required = feature.get("required", True)
    if not isinstance(required, bool):
        raise ValueError(f"{name} : required doit valoir true ou false.")
    for key in ("label", "unit"):
        if feature.get(key) is not None and not isinstance(feature[key], str):
            raise ValueError(f"{name} : {key} doit être un texte.")

    # strict : ni texte ("12000"), ni booléen, ni décimal pour un entier. Les nombres non finis
    # (Infinity, NaN, que le décodeur JSON de Python accepte) sont refusés.
    base = {"categorical": str, "integer": int, "numeric": float}[kind]
    constraints: dict[str, Any] = {}
    if allowed is not None and kind == "categorical":
        # Un Literal de textes refuse déjà tout ce qui n'est pas l'un de ces textes.
        annotation: Any = Literal[tuple(allowed)]
    elif allowed is not None:
        # Un Literal de nombres accepterait 36.0 ou true : type strict, bornes, puis contrôle
        # d'appartenance. Le JSON Schema est écrit à la main sur ce type, pour que enum reste
        # dans la branche non nulle d'un champ facultatif.
        published: dict[str, Any] = {"type": "integer" if kind == "integer" else "number", "enum": list(allowed)}
        metadata: list[Any] = [Strict()]
        if kind == "numeric":
            metadata.append(AllowInfNan(False))
        if low is not None:
            metadata.append(annotated_types.Ge(low))
            published["minimum"] = low
        if high is not None:
            metadata.append(annotated_types.Le(high))
            published["maximum"] = high
        annotation = Annotated[base, *metadata, _member_of(allowed), WithJsonSchema(published)]
    elif kind == "numeric":
        annotation = base
        constraints["strict"] = True
        constraints["allow_inf_nan"] = False
        if low is not None:
            constraints["ge"] = low
        if high is not None:
            constraints["le"] = high
    else:
        # Contraintes posées sur le type lui-même, avant l'union avec None d'un champ
        # facultatif : le JSON Schema publié garde minimum et maximum dans la branche du type.
        bounds = {key: value for key, value in (("ge", low), ("le", high)) if value is not None}
        if kind == "categorical":
            # PostgreSQL refuse le caractère NUL dans un jsonb : l'inférence ne pourrait pas être enregistrée.
            annotation = Annotated[str, Field(strict=True), AfterValidator(_without_nul)]
        else:
            # Un entier au-delà de 2**53 ne passe pas toujours sans perte en float64 pour le modèle.
            annotation = Annotated[int, Field(strict=True, **bounds), AfterValidator(_exact_integer)]

    if feature.get("example") is not None:
        try:
            TypeAdapter(Annotated[annotation, Field(**constraints)]).validate_python(feature["example"])
        except ValidationError as error:
            raise ValueError(f"{name} : example ne respecte pas le type ou les contraintes de la variable.") from error
        constraints["examples"] = [feature["example"]]
    if feature.get("label"):
        constraints["title"] = feature["label"]
    if feature.get("unit"):
        constraints["description"] = f"Unité : {feature['unit']}"

    if required:
        return annotation, Field(..., **constraints)
    return annotation | None, Field(default=None, **constraints)
