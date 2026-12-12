// Réponses du mode simulé (src/ui/src/mock/predict.js) : même format que l'API réelle.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checkPrediction, checkTraining } from '../src/http.js'
import { SIMULATED_MODEL, simulatedPrediction } from '../src/mock/predict.js'
import { PROMOTION_THRESHOLD, simulatedTraining } from '../src/mock/train.js'

const mockSchema = JSON.parse(readFileSync(new URL('../src/mock/schema.json', import.meta.url), 'utf8'))
const apiDoc = readFileSync(new URL('../../../docs/api.md', import.meta.url), 'utf8')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

test('la réponse simulée a exactement les champs de PredictResponse (docs/api.md)', () => {
  const response = simulatedPrediction(mockSchema.examples.moyen, new Date('2026-12-05T10:00:00Z'))
  assert.deepEqual(Object.keys(response).sort(), [
    'created_at',
    'decision',
    'decision_threshold',
    'default_probability',
    'inference_id',
    'model_name',
    'model_version',
  ])
  assert.match(response.inference_id, UUID)
  assert.equal(response.created_at, '2026-12-05T10:00:00.000Z')
  assert.match(response.model_version, /^[1-9][0-9]*$/)
  assert.equal(response.decision_threshold, SIMULATED_MODEL.decision_threshold)
})

test('la décision simulée suit la règle de l’API : refus si probabilité >= seuil', () => {
  for (const example of Object.values(mockSchema.examples)) {
    const response = simulatedPrediction(example)
    assert.ok(response.default_probability >= 0 && response.default_probability <= 1)
    const expected = response.default_probability >= response.decision_threshold ? 'reject' : 'approve'
    assert.equal(response.decision, expected)
  }
})

test('les réponses simulées passent le contrôle de format de l’interface (checkPrediction)', () => {
  for (const example of Object.values(mockSchema.examples)) {
    const response = simulatedPrediction(example)
    assert.equal(checkPrediction(response), response)
  }
})

test('les trois exemples donnent des réponses différentes : prudent et moyen accordés, risqué refusé', () => {
  const decision = (profile) => simulatedPrediction(mockSchema.examples[profile]).decision
  assert.equal(decision('prudent'), 'approve')
  assert.equal(decision('moyen'), 'approve')
  assert.equal(decision('risque'), 'reject')
})

// Bloc JSON de l'exemple SchemaResponse. \r? : sous Windows, Git peut extraire docs/api.md avec des
// fins de ligne CRLF (core.autocrlf=true).
function schemaExample(doc) {
  const block = /<!-- exemple: SchemaResponse -->\s*```json\r?\n([\s\S]*?)\r?\n```/.exec(doc)
  assert.ok(block, 'docs/api.md contient un exemple SchemaResponse')
  return JSON.parse(block[1])
}

test('le mode simulé publie le contrat v1 : la réponse de GET /schema donnée en exemple par docs/api.md', () => {
  assert.deepEqual(mockSchema, schemaExample(apiDoc))
  assert.equal(mockSchema.contract_version, 'v1')
  assert.equal(Object.keys(mockSchema.request_schema.properties).length, 15)
})

test('l’exemple de docs/api.md se lit aussi avec des fins de ligne CRLF (extraction sous Windows)', () => {
  const crlf = apiDoc.replace(/\r?\n/g, '\r\n')
  assert.ok(crlf.includes('\r\n'))
  assert.deepEqual(schemaExample(crlf), schemaExample(apiDoc))
})

test('les probabilités simulées des trois exemples sont celles du kit de design : 8,8 %, 18,9 % et 70,8 %', () => {
  const probability = (profile) => simulatedPrediction(mockSchema.examples[profile]).default_probability
  assert.equal(probability('prudent'), 0.0883)
  assert.equal(probability('moyen'), 0.1885)
  assert.equal(probability('risque'), 0.7084)
})

test('entraînement simulé : default et rapide sont promus en version suivante, faible est refusé', () => {
  const served = { ...SIMULATED_MODEL }
  const rapide = simulatedTraining('rapide', served)
  assert.deepEqual(checkTraining(rapide.response), rapide.response)
  assert.equal(rapide.response.status, 'promoted')
  assert.equal(rapide.response.model_version, '4')
  assert.ok(rapide.response.metric_value >= PROMOTION_THRESHOLD)
  assert.deepEqual(rapide.served, { name: 'credit-default', version: '4', decision_threshold: 0.62 })

  const faible = simulatedTraining('faible', rapide.served)
  assert.deepEqual(checkTraining(faible.response), faible.response)
  assert.equal(faible.response.status, 'rejected')
  assert.equal(faible.response.model_version, null)
  assert.ok(faible.response.metric_value < PROMOTION_THRESHOLD)
  assert.equal(faible.served, rapide.served, 'le modèle en service ne change pas')

  assert.equal(simulatedTraining('default', null).response.model_version, '1')
  assert.equal(PROMOTION_THRESHOLD, 0.6502)
})

test('après une promotion simulée, les prédictions donnent la nouvelle version et son seuil', () => {
  const model = { name: 'credit-default', version: '4', decision_threshold: 0.62 }
  const response = simulatedPrediction(mockSchema.examples.risque, new Date(), model)
  assert.equal(response.model_version, '4')
  assert.equal(response.decision_threshold, 0.62)
  assert.equal(response.decision, 'reject')
})
