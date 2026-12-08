// Appels à l'API, ou au mode simulé quand l'interface est lancée par npm run dev:mock.
// Les appels HTTP eux-mêmes sont dans http.js.
import { fetchPrediction, fetchSchema } from './http.js'

export { ApiError } from './http.js'

/** Vrai quand l'interface tourne sans API (vite --mode mock). */
export const SIMULATED = import.meta.env.MODE === 'mock'

/** GET /schema : de quoi construire le formulaire. */
export async function getSchema() {
  if (SIMULATED) return (await import('./mock/index.js')).getSchema()
  return fetchSchema()
}

/** POST /predict : probabilité de défaut et décision pour une demande. */
export async function predict(payload) {
  if (SIMULATED) return (await import('./mock/index.js')).predict(payload)
  return fetchPrediction(payload)
}
