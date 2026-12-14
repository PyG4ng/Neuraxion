// Le mouvement : découpage des titres (src/letters.js) et gerbe de confettis (src/scene/burst.js).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { letterUnits } from '../src/letters.js'
import { burstPieces } from '../src/scene/burst.js'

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

test('la gerbe part du point donné, vers le haut, avec le nombre de pièces demandé', () => {
  const pieces = burstPieces(300, 200, 40)
  assert.equal(pieces.length, 40)
  for (const piece of pieces) {
    assert.equal(piece.x, 300)
    assert.equal(piece.y, 200)
    // y descend à l’écran : une vitesse négative monte.
    assert.ok(piece.vy < 0 || Math.abs(piece.vx) > 0, 'aucune pièce immobile')
    assert.ok(piece.size >= 7 && piece.size <= 16)
  }
  assert.ok(pieces.filter((piece) => piece.vy < 0).length > pieces.length / 2, 'la plupart des pièces montent')
})

test('la gerbe ne dépend que du hasard qu’on lui donne', () => {
  const fixed = () => 0.5
  const [first] = burstPieces(0, 0, 1, fixed)
  // Au milieu de l’éventail : droit vers le haut, à vitesse moyenne.
  assert.ok(Math.abs(first.vx) < 1e-9)
  assert.equal(first.vy, -810)
  assert.equal(first.size, 11.5)
  assert.deepEqual(burstPieces(5, 6, 3, fixed), burstPieces(5, 6, 3, fixed))
})
