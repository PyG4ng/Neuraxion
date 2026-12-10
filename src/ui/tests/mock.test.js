// Réponses du mode simulé (src/ui/src/mock/predict.js) : même format que l'API réelle.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SIMULATED_MODEL, simulatedPrediction } from '../src/mock/predict.js'

const mockSchema = JSON.parse(readFileSync(new URL('../src/mock/schema.json', import.meta.url), 'utf8'))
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

test('les trois exemples donnent des réponses différentes : prudent et moyen accordés, risqué refusé', () => {
  const decision = (profile) => simulatedPrediction(mockSchema.examples[profile]).decision
  assert.equal(decision('prudent'), 'approve')
  assert.equal(decision('moyen'), 'approve')
  assert.equal(decision('risque'), 'reject')
})
