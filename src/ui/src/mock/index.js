// Mode simulé (npm run dev:mock) : l'interface fonctionne sans API.
//
// schema.json est la réponse de GET /schema donnée en exemple dans docs/api.md (contrat C4),
// avec son contrat d'illustration à quatre variables. Quand le contrat de données réel
// (contracts/features.yaml, lot P1) sera fusionné, l'API réelle publiera ses propres champs :
// l'interface les affichera sans changement, puisqu'elle lit le schéma.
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
