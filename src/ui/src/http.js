// Appels HTTP à l'API. Tout passe par /api, que Vite relaie vers API_URL (vite.config.js).
// Les erreurs suivent le format commun de l'API : {detail, code, errors} (docs/api.md).
// Ce module ne dépend pas de Vite : les tests l'importent tel quel, avec un faux fetch.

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
const DECISIONS = ['approve', 'reject']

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
 * Refuse une réponse 200 qui ne permet pas d'afficher une décision (PredictResponse, docs/api.md) :
 * mieux vaut une erreur claire qu'un « Prêt refusé » avec des pourcentages NaN. La décision doit
 * aussi suivre la règle de l'API (refus si probabilité >= seuil), que l'interface explique.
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
        "Réponse inattendue de l'API : la décision, la probabilité, le seuil ou le modèle manque, " +
        'ou la décision ne suit pas le seuil.',
    })
  }
  return body
}

async function request(path, options = {}) {
  let response
  try {
    response = await fetch(`/api${path}`, options)
  } catch {
    throw new ApiError({ status: 0, code: 'API_UNREACHABLE', detail: UNREACHABLE })
  }
  const body = await response.json().catch(() => null)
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

function isText(value) {
  return typeof value === 'string' && value !== ''
}
