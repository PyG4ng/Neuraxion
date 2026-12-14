// Appels à l'API, ou au mode simulé quand l'interface est lancée par npm run dev:mock.
// Les appels HTTP eux-mêmes sont dans http.js. Les réponses simulées passent par les mêmes contrôles
// de format (checkPrediction, checkTraining, checkFeedback) que celles de l'API.
import {
  checkFeedback,
  checkPrediction,
  checkTraining,
  fetchFeedback,
  fetchHealth,
  fetchPrediction,
  fetchSchema,
  fetchTraining,
} from './http.js'
import { feedbackBody } from './feedback.js'

export { ApiError } from './http.js'

/** Vrai quand l'interface tourne sans API (vite --mode mock). */
export const SIMULATED = import.meta.env.MODE === 'mock'

async function mock() {
  return import('./mock/index.js')
}

/** GET /schema : de quoi construire le formulaire. */
export async function getSchema() {
  if (SIMULATED) return (await mock()).getSchema()
  return fetchSchema()
}

/** POST /predict : probabilité de défaut et décision pour une demande. */
export async function predict(payload) {
  if (SIMULATED) return checkPrediction(await (await mock()).predict(payload))
  return fetchPrediction(payload)
}

/** GET /health : état de l'API, de la base et du modèle servi, à lire avec readHealth (health.js). */
export async function getHealth() {
  if (SIMULATED) return (await mock()).getHealth()
  return fetchHealth()
}

/** POST /train : entraînement avec un préréglage, réponse à la fin seulement. */
export async function train(preset, key) {
  if (SIMULATED) return checkTraining(await (await mock()).train(preset, key))
  return fetchTraining(preset, key)
}

/** POST /feedback : accord ou désaccord avec une décision, et commentaire facultatif. */
export async function sendFeedback(inferenceId, feedback, comment = null) {
  if (SIMULATED) {
    const response = await (await mock()).sendFeedback(feedbackBody(inferenceId, feedback, comment))
    return checkFeedback(response, inferenceId, feedback, comment)
  }
  return fetchFeedback(inferenceId, feedback, comment)
}
