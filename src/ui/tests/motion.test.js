// Le mouvement : découpage des titres lettre par lettre (src/letters.js).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { letterUnits } from '../src/letters.js'

test('un mot se découpe lettre par lettre, la ponctuation reste avec la lettre d’avant', () => {
  assert.deepEqual(letterUnits('prêt,'), ['p', 'r', 'ê', 't,'])
  assert.deepEqual(letterUnits('d’un'), ['d’', 'u', 'n'])
  assert.deepEqual(letterUnits('instant.'), ['i', 'n', 's', 't', 'a', 'n', 't.'])
  // Rien ne se perd : les morceaux redonnent le mot.
  assert.equal(letterUnits('Neuraxion,').join(''), 'Neuraxion,')
  // Une ponctuation en tête de mot n’a pas de lettre à suivre.
  assert.deepEqual(letterUnits('.5'), ['.', '5'])
  assert.deepEqual(letterUnits(''), [])
})
