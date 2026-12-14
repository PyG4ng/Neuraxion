// Mode simulé (npm run dev:mock) : l'interface fonctionne sans API.
//
// schema.json est la réponse de GET /schema donnée en exemple par docs/api.md, avec le contrat v1
// (contracts/features.yaml, 15 variables) : tests/mock.test.js vérifie que les deux restent
// identiques. Les réponses sont calculées dans le navigateur et ne viennent d'aucun modèle.
//
// L'état de cette fausse API (modèle servi et sa ROC-AUC, inférences, entraînement en cours) ne
// vit que dans la page : il repart du modèle version 3 à chaque rechargement.
import { ApiError } from '../http.js'
import { simulatedFeedback } from './feedback.js'
import schemaResponse from './schema.json'
import { SIMULATED_MODEL, simulatedPrediction } from './predict.js'
import { SIMULATED_DURATION_MS, SIMULATED_MODEL_METRIC, simulatedTraining } from './train.js'

// Petit délai, pour voir l'état « chargement » comme avec une vraie API.
const DELAY_MS = 400

// Message de l'API (src/api/train.py), repris tel quel.
const IN_PROGRESS_DETAIL = 'Un entraînement est déjà en cours. Réessayez quand il sera terminé.'

let served = { ...SIMULATED_MODEL }
// ROC-AUC du modèle servi : celle qu'un candidat doit battre. GET /health ne la donne pas.
let servedMetric = SIMULATED_MODEL_METRIC
let training = false
const inferences = new Set()

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

export async function getSchema() {
  await wait(DELAY_MS)
  return structuredClone(schemaResponse)
}

export async function predict(payload) {
  await wait(DELAY_MS)
  const response = simulatedPrediction(payload, new Date(), served)
  inferences.add(response.inference_id)
  return response
}

export async function getHealth() {
  await wait(DELAY_MS / 2)
  return { status: 'ok', database: 'ok', model: { ...served } }
}

export async function train(preset) {
  if (!Object.hasOwn(SIMULATED_DURATION_MS, preset)) {
    throw new ApiError({
      status: 422,
      code: 'VALIDATION_ERROR',
      detail: 'La demande a été refusée : le préréglage est inconnu.',
      errors: [{ field: 'preset', message: 'valeur non permise, valeurs possibles : default, rapide, faible' }],
    })
  }
  if (training) throw new ApiError({ status: 409, code: 'TRAINING_IN_PROGRESS', detail: IN_PROGRESS_DETAIL })
  training = true
  try {
    await wait(SIMULATED_DURATION_MS[preset])
    const result = simulatedTraining(preset, served, servedMetric)
    served = result.served
    servedMetric = result.servedMetric
    return result.response
  } finally {
    training = false
  }
}

/** @param {{inference_id: string, feedback: string, comment?: string}} body  corps de POST /feedback */
export async function sendFeedback(body) {
  await wait(DELAY_MS)
  return simulatedFeedback(body, inferences)
}
