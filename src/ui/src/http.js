// Appels HTTP à l'API. Tout passe par /api, que Vite relaie vers API_URL (vite.config.js).
// Les erreurs suivent le format commun de l'API : {detail, code, errors} (docs/api.md).
// Ce module ne dépend pas de Vite : les tests l'importent tel quel, avec un faux fetch.
import { commentToSend, feedbackBody } from './feedback.js'

/** Erreur renvoyée par l'API, ou API injoignable (code API_UNREACHABLE, statut 0). */
export class ApiError extends Error {
  constructor({ status, code, detail, errors = null }) {
    super(detail)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.detail = detail
    this.errors = errors
  }
}

const UNREACHABLE = "L'API ne répond pas. Vérifiez qu'elle est lancée, puis réessayez."
// Au-delà, un appel est abandonné et l'API est dite injoignable. POST /train n'a pas de limite :
// un entraînement dure plusieurs minutes (docs/api.md).
const TIMEOUT_MS = 30_000
const DECISIONS = ['approve', 'reject']
const FEEDBACKS = ['agree', 'disagree']
// Même règle que l'API (MODEL_VERSION_PATTERN, src/api/schemas.py) : un entier positif en texte.
const MODEL_VERSION = /^[1-9][0-9]*$/

/** GET /schema : de quoi construire le formulaire. */
export async function fetchSchema() {
  return request('/schema')
}

/** POST /predict : probabilité de défaut et décision pour une demande. */
export async function fetchPrediction(payload) {
  const body = await request('/predict', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return checkPrediction(body)
}

/**
 * Refuse une réponse 200 qui ne permet pas d'afficher un résultat (PredictResponse, docs/api.md) :
 * mieux vaut une erreur claire qu'un « Risque de défaut élevé » avec des pourcentages NaN. La
 * décision de l'API doit aussi suivre sa règle (reject si probabilité >= seuil), que l'interface
 * explique.
 */
export function checkPrediction(body) {
  const usable =
    body !== null &&
    typeof body === 'object' &&
    DECISIONS.includes(body.decision) &&
    isProbability(body.default_probability) &&
    isProbability(body.decision_threshold) &&
    isText(body.model_name) &&
    isText(body.model_version) &&
    body.decision === (body.default_probability >= body.decision_threshold ? 'reject' : 'approve')
  if (!usable) {
    throw new ApiError({
      status: 200,
      code: 'UNEXPECTED_RESPONSE',
      detail:
        "Réponse inattendue de l'API, sans résultat exploitable : le niveau de risque, la probabilité, " +
        'le seuil ou le modèle manque, ou le niveau de risque ne suit pas le seuil.',
    })
  }
  return body
}

/** GET /health : état de l'API, de la base et du modèle servi. La réponse est lue par health.js. */
export async function fetchHealth() {
  return request('/health')
}

/**
 * POST /train : entraîne avec un préréglage, puis promeut le modèle s'il atteint le seuil et fait
 * mieux que le modèle en service.
 * La clé part dans l'en-tête X-API-Key et n'est gardée nulle part.
 */
export async function fetchTraining(preset, key) {
  const body = await request('/train', {
    timeout: null,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': key },
    body: JSON.stringify({ preset }),
  })
  return checkTraining(body)
}

/**
 * POST /feedback : accord (agree) ou désaccord (disagree) avec la décision d'une inférence, et
 * commentaire facultatif. L'API remplace l'avis et le commentaire : sans commentaire, le
 * commentaire précédent est effacé (voir feedback.js).
 */
export async function fetchFeedback(inferenceId, feedback, comment = null) {
  const body = await request('/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(feedbackBody(inferenceId, feedback, comment)),
  })
  return checkFeedback(body, inferenceId, feedback, comment)
}

/**
 * Refuse une réponse 200 de POST /train qui ne permet pas d'afficher un verdict (TrainResponse,
 * docs/api.md) : statut, métriques, seuils, run et version doivent être là et cohérents, comme
 * le vérifie le modèle Pydantic de l'API. La métrique du modèle en service peut valoir null
 * (aucun modèle à battre), jamais manquer.
 */
export function checkTraining(body) {
  const promoted = body?.status === 'promoted'
  const usable =
    body !== null &&
    typeof body === 'object' &&
    ['promoted', 'rejected'].includes(body.status) &&
    body.promoted === promoted &&
    isText(body.run_id) &&
    isText(body.metric_name) &&
    isFiniteNumber(body.metric_value) &&
    isFiniteNumber(body.promotion_threshold) &&
    (body.champion_metric_value === null || isFiniteNumber(body.champion_metric_value)) &&
    isProbability(body.decision_threshold) &&
    (promoted ? isText(body.model_version) && MODEL_VERSION.test(body.model_version) : body.model_version === null)
  if (!usable) {
    throw new ApiError({
      status: 200,
      code: 'UNEXPECTED_RESPONSE',
      detail:
        "Réponse inattendue de l'API : le statut, une métrique, un seuil, le run ou la version manque, " +
        'ou ils ne concordent pas.',
    })
  }
  return body
}

/**
 * Refuse une réponse 200 de POST /feedback qui ne reprend pas l'inférence et l'avis envoyés.
 * Le commentaire enregistré peut différer du texte envoyé (l'API retire aussi des espaces que
 * String.trim garde) : il doit seulement être un texte ou null, et null si aucun n'est parti.
 */
export function checkFeedback(body, inferenceId, feedback, comment = null) {
  const sent = commentToSend(comment)
  const usable =
    body !== null &&
    typeof body === 'object' &&
    FEEDBACKS.includes(body.feedback) &&
    body.feedback === feedback &&
    typeof body.inference_id === 'string' &&
    body.inference_id.toLowerCase() === String(inferenceId).toLowerCase() &&
    (sent === null ? body.comment === undefined || body.comment === null : body.comment === null || isText(body.comment))
  if (!usable) {
    throw new ApiError({
      status: 200,
      code: 'UNEXPECTED_RESPONSE',
      detail: "Réponse inattendue de l'API : l'avis enregistré ne correspond pas à l'avis envoyé.",
    })
  }
  return body
}

async function request(path, { timeout = TIMEOUT_MS, ...options } = {}) {
  const signal = timeout === null ? undefined : AbortSignal.timeout(timeout)
  let response
  try {
    response = await fetch(`/api${path}`, signal ? { ...options, signal } : options)
  } catch {
    throw new ApiError({ status: 0, code: 'API_UNREACHABLE', detail: UNREACHABLE })
  }
  const body = await response.json().catch(() => null)
  // Le délai peut tomber pendant la lecture du corps : l'API n'a pas fini de répondre.
  if (signal?.aborted) throw new ApiError({ status: 0, code: 'API_UNREACHABLE', detail: UNREACHABLE })
  if (response.ok && body !== null) return body

  if (isCommonError(body)) {
    throw new ApiError({
      status: response.status,
      code: body.code,
      detail: body.detail,
      errors: Array.isArray(body.errors) ? body.errors : null,
    })
  }
  // Une réponse 5xx sans le format commun ne vient pas de l'API : c'est le relais de Vite
  // qui n'a pas pu la joindre.
  if (response.status >= 500) {
    throw new ApiError({ status: response.status, code: 'API_UNREACHABLE', detail: UNREACHABLE })
  }
  throw new ApiError({
    status: response.status,
    code: 'UNEXPECTED_RESPONSE',
    detail: `Réponse inattendue de l'API (statut ${response.status}).`,
  })
}

function isCommonError(body) {
  return body !== null && typeof body === 'object' && typeof body.code === 'string' && typeof body.detail === 'string'
}

function isProbability(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function isText(value) {
  return typeof value === 'string' && value !== ''
}
