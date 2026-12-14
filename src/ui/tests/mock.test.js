// Réponses du mode simulé (src/ui/src/mock/predict.js) : même format que l'API réelle.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checkPrediction, checkTraining } from '../src/http.js'
import { SIMULATED_MODEL, simulatedPrediction } from '../src/mock/predict.js'
import { PROMOTION_THRESHOLD, SIMULATED_MODEL_METRIC, simulatedTraining } from '../src/mock/train.js'
import { PRESETS, candidateStop, trainingVerdict } from '../src/training.js'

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

test('entraînement simulé : face au modèle simulé en service, les trois préréglages sont refusés, chacun pour sa cause', () => {
  const served = { ...SIMULATED_MODEL }
  // Le modèle simulé en service a la ROC-AUC de default, comme celui entraîné au démarrage.
  assert.equal(SIMULATED_MODEL_METRIC, 0.669)
  // Cause du refus (docs/api.md, POST /train), puis station devant laquelle le candidat s'arrête :
  // default et rapide franchissent la barre, faible reste devant.
  const expected = {
    default: ['champion', 'served'],
    rapide: ['champion', 'served'],
    faible: ['threshold', 'gate'],
  }
  assert.deepEqual(
    PRESETS.map((preset) => preset.id),
    Object.keys(expected),
  )
  for (const preset of PRESETS) {
    const { response, served: next, servedMetric } = simulatedTraining(preset.id, served, SIMULATED_MODEL_METRIC)
    assert.deepEqual(checkTraining(response), response)
    assert.equal(response.status, 'rejected', preset.id)
    assert.equal(response.champion_metric_value, SIMULATED_MODEL_METRIC)
    const verdict = trainingVerdict(response, served, served)
    assert.deepEqual([verdict.refusal, candidateStop(verdict)], expected[preset.id], preset.id)
    assert.equal(next, served, 'le modèle en service ne change pas')
    assert.equal(servedMetric, SIMULATED_MODEL_METRIC)
  }
  assert.equal(PROMOTION_THRESHOLD, 0.6502)
})

test('entraînement simulé : sans modèle à battre, seul le seuil décide ; ensuite il faut faire mieux que le promu', () => {
  // Aucun modèle en service : rapide est promu en version 1.
  const first = simulatedTraining('rapide', null)
  assert.deepEqual(checkTraining(first.response), first.response)
  assert.equal(first.response.status, 'promoted')
  assert.equal(first.response.champion_metric_value, null)
  assert.deepEqual(first.served, { name: 'credit-default', version: '1', decision_threshold: 0.62 })
  assert.equal(first.servedMetric, 0.66)
  // default fait mieux : version 2.
  const second = simulatedTraining('default', first.served, first.servedMetric)
  assert.equal(second.response.status, 'promoted')
  assert.equal(second.response.champion_metric_value, 0.66)
  assert.equal(second.response.model_version, '2')
  // rapide ne bat plus default, et faible reste sous le seuil.
  for (const preset of ['rapide', 'faible']) {
    const next = simulatedTraining(preset, second.served, second.servedMetric)
    assert.equal(next.response.status, 'rejected', preset)
    assert.equal(next.served, second.served)
  }
  // Un modèle en service dont la ROC-AUC est inconnue : seul le seuil décide, comme dans l'API.
  const unknown = simulatedTraining('rapide', { ...SIMULATED_MODEL }, null)
  assert.equal(unknown.response.status, 'promoted')
  assert.equal(unknown.response.model_version, '4')
  assert.equal(unknown.response.champion_metric_value, null)
})

test('après une promotion simulée, les prédictions donnent la nouvelle version et son seuil', () => {
  const model = { name: 'credit-default', version: '4', decision_threshold: 0.62 }
  const response = simulatedPrediction(mockSchema.examples.risque, new Date(), model)
  assert.equal(response.model_version, '4')
  assert.equal(response.decision_threshold, 0.62)
  assert.equal(response.decision, 'reject')
})
