// Mode simulé (npm run dev:mock) : l'interface fonctionne sans API.
//
// schema.json est un contrat d'illustration à quatre variables : la réponse de GET /schema
// donnée en exemple par la première version de docs/api.md (contrat C4). L'API réelle publie le
// contrat v1 (contracts/features.yaml, 15 variables) : l'interface l'affiche sans changement,
// puisqu'elle lit le schéma.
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
