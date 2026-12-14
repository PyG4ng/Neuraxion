// Identifiant d'une inférence (src/ui/src/inference.js).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isInferenceId } from '../src/inference.js'

const ID = 'b3e9d0c4-7a21-4f6e-8d53-2c9a1e0f4b77'

test('l’identifiant renvoyé par POST /predict est reconnu, en minuscules ou en majuscules', () => {
  assert.equal(isInferenceId(ID), true)
  assert.equal(isInferenceId(ID.toUpperCase()), true)
})

test('un texte qui n’a pas la forme d’un UUID n’est pas un identifiant', () => {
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
    assert.equal(isInferenceId(value), false, String(value))
  }
})
