// Appels à l'API, ou au mode simulé quand l'interface est lancée par npm run dev:mock.
//
// En mode normal, tout passe par /api, que Vite relaie vers API_URL (vite.config.js).
// Les erreurs suivent le format commun de l'API : {detail, code, errors} (docs/api.md).

/** Vrai quand l'interface tourne sans API (vite --mode mock). */
export const SIMULATED = import.meta.env.MODE === 'mock'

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

/** GET /schema : de quoi construire le formulaire. */
export async function getSchema() {
  if (SIMULATED) return (await import('./mock/index.js')).getSchema()
  return request('/schema')
}

/** POST /predict : probabilité de défaut et décision pour une demande. */
export async function predict(payload) {
  if (SIMULATED) return (await import('./mock/index.js')).predict(payload)
  return request('/predict', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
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
