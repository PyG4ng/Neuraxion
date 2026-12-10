// Mode simulé (npm run dev:mock) : l'interface fonctionne sans API.
//
// schema.json est la réponse de GET /schema donnée en exemple par docs/api.md, avec le contrat v1
// (contracts/features.yaml, 15 variables) : tests/mock.test.js vérifie que les deux restent
// identiques. Les réponses sont calculées dans le navigateur et ne viennent d'aucun modèle.
import schemaResponse from './schema.json'
import { simulatedPrediction } from './predict.js'

// Petit délai, pour voir l'état « chargement » comme avec une vraie API.
const DELAY_MS = 400

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

export async function getSchema() {
  await wait(DELAY_MS)
  return structuredClone(schemaResponse)
}

export async function predict(payload) {
  await wait(DELAY_MS)
  return simulatedPrediction(payload)
}
