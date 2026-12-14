// Avis et commentaire de l'onglet Votre avis (src/ui/src/feedback.js) et POST /feedback du mode
// simulé (src/ui/src/mock/feedback.js).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  COMMENT_MAX,
  commentChanged,
  commentError,
  commentToSend,
  feedbackBody,
  feedbackStatus,
} from '../src/feedback.js'
import { NOT_FOUND_DETAIL, commentProblem, simulatedFeedback } from '../src/mock/feedback.js'

const INFERENCE = '6f1c2a7e-3b4d-4c8a-9e21-5d7f0a1b2c3d'

test('la borne du commentaire est celle de l’API (src/api/schemas.py)', () => {
  const schemas = readFileSync(new URL('../../api/schemas.py', import.meta.url), 'utf8')
  const bound = /^FEEDBACK_COMMENT_MAX = (\d+)$/m.exec(schemas)
  // Avant la fusion de #82, l'API n'a pas de commentaire : rien à comparer.
  if (bound) assert.equal(COMMENT_MAX, Number(bound[1]))
  assert.equal(COMMENT_MAX, 500)
})

test('commentaire envoyé : sans espaces autour, null s’il est vide ou absent', () => {
  assert.equal(commentToSend('  Revenus stables.\n'), 'Revenus stables.')
  assert.equal(commentToSend('a  b'), 'a  b')
  for (const text of ['', '   ', '\n\t', ' ', ' ', null, undefined]) {
    assert.equal(commentToSend(text), null, JSON.stringify(text))
  }
  for (const text of [0, 42, true, [], {}, Number.NaN]) assert.throws(() => commentToSend(text), TypeError, String(text))
})

test('corps de POST /feedback : comment seulement s’il y en a un', () => {
  assert.deepEqual(feedbackBody(INFERENCE, 'agree', ' Bon. '), { inference_id: INFERENCE, feedback: 'agree', comment: 'Bon.' })
  assert.deepEqual(feedbackBody(INFERENCE, 'agree', '   '), { inference_id: INFERENCE, feedback: 'agree' })
  assert.deepEqual(feedbackBody(INFERENCE, 'disagree'), { inference_id: INFERENCE, feedback: 'disagree' })
})

test('commentaire modifié : comparé au commentaire enregistré, espaces autour mis à part', () => {
  const saved = { feedback: 'disagree', comment: 'Revenus stables.' }
  assert.equal(commentChanged('Revenus stables.', saved), false)
  assert.equal(commentChanged('  Revenus stables.  ', saved), false)
  assert.equal(commentChanged('Revenus stables', saved), true)
  // Zone vidée : il faut l'enregistrer pour effacer le commentaire.
  assert.equal(commentChanged('', saved), true)
  const none = { feedback: 'agree', comment: null }
  assert.equal(commentChanged('', none), false)
  assert.equal(commentChanged('   ', none), false)
  assert.equal(commentChanged('x', none), true)
  assert.equal(commentChanged('', undefined), false)
})

test('ligne d’état : l’avis, et s’il porte un commentaire', () => {
  assert.equal(feedbackStatus(undefined), null)
  assert.equal(
    feedbackStatus({ feedback: 'agree', comment: null }),
    'Avis enregistré : d’accord. Vous pouvez en changer à tout moment.',
  )
  assert.equal(
    feedbackStatus({ feedback: 'disagree', comment: 'Trop sévère.' }),
    'Avis enregistré : pas d’accord, avec votre commentaire. Vous pouvez en changer à tout moment.',
  )
})

test('erreur sur le commentaire : le message de l’API pour le champ comment, sinon null', () => {
  const error = {
    errors: [
      { field: 'feedback', message: 'valeur non permise' },
      { field: 'comment', message: 'doit contenir au plus 500 caractères' },
    ],
  }
  assert.equal(commentError(error), 'doit contenir au plus 500 caractères')
  for (const other of [null, undefined, {}, { errors: null }, { errors: [{ field: 'feedback', message: 'x' }] }, { errors: [{ field: 'comment' }] }]) {
    assert.equal(commentError(other), null, JSON.stringify(other))
  }
})

test('mode simulé : le commentaire est contrôlé comme par l’API', () => {
  const ok = [undefined, null, '', ' ', 'a'.repeat(500), '😀'.repeat(500), 'Revenus stables.']
  for (const comment of ok) assert.equal(commentProblem(comment), null, String(comment).slice(0, 20))
  assert.equal(commentProblem('a'.repeat(501)), 'doit contenir au plus 500 caractères')
  // Comptés en points de code, comme Python : 501 emoji dépassent, comme 499 lettres et 2 espaces de trop.
  assert.equal(commentProblem('😀'.repeat(501)), 'doit contenir au plus 500 caractères')
  assert.equal(commentProblem(`  ${'a'.repeat(499)}  `), 'doit contenir au plus 500 caractères')
  assert.equal(commentProblem('a\u0000b'), 'doit être une chaîne de caractères valide')
  for (const comment of [42, true, ['a'], {}]) assert.equal(commentProblem(comment), 'doit être une chaîne de caractères')
})

test('mode simulé : réponse de POST /feedback, 422 avant 404, comme l’API', () => {
  const known = new Set([INFERENCE])
  assert.deepEqual(simulatedFeedback({ inference_id: INFERENCE, feedback: 'disagree', comment: ' Trop sévère. ' }, known), {
    inference_id: INFERENCE,
    feedback: 'disagree',
    comment: 'Trop sévère.',
  })
  assert.deepEqual(simulatedFeedback({ inference_id: INFERENCE, feedback: 'agree' }, known), {
    inference_id: INFERENCE,
    feedback: 'agree',
    comment: null,
  })
  assert.throws(() => simulatedFeedback({ inference_id: INFERENCE, feedback: 'agree', comment: 'a'.repeat(501) }, known), {
    status: 422,
    code: 'VALIDATION_ERROR',
    errors: [{ field: 'comment', message: 'doit contenir au plus 500 caractères' }],
  })
  const unknown = new Set()
  assert.throws(() => simulatedFeedback({ inference_id: INFERENCE, feedback: 'agree' }, unknown), {
    status: 404,
    code: 'NOT_FOUND',
    message: NOT_FOUND_DETAIL,
  })
  assert.throws(() => simulatedFeedback({ inference_id: INFERENCE, feedback: 'agree', comment: 1 }, unknown), { status: 422 })
})
