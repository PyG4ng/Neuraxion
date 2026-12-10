// Identifiant et requête SQL de l'onglet Le modèle (src/ui/src/inference.js).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inferenceQuery, isInferenceId } from '../src/inference.js'

const ID = 'b3e9d0c4-7a21-4f6e-8d53-2c9a1e0f4b77'

test('la requête du kit de design, avec l’identifiant renvoyé par POST /predict', () => {
  assert.equal(
    inferenceQuery(ID),
    "SELECT id, created_at, prediction, decision, model_version FROM inferences WHERE id = 'b3e9d0c4-7a21-4f6e-8d53-2c9a1e0f4b77';",
  )
  assert.equal(isInferenceId(ID.toUpperCase()), true)
})

test('un identifiant qui n’a pas la forme d’un UUID ne donne aucune requête', () => {
  const broken = [
    undefined,
    null,
    '',
    42,
    `${ID}'; DROP TABLE inferences; --`,
    ID.slice(1),
    ` ${ID}`,
    `${ID}\n`,
    ID.replaceAll('-', ''),
    'g3e9d0c4-7a21-4f6e-8d53-2c9a1e0f4b77',
  ]
  for (const value of broken) {
    assert.equal(inferenceQuery(value), null, String(value))
    assert.equal(isInferenceId(value), false, String(value))
  }
})
