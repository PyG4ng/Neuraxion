// Message affiché pour une erreur (src/ui/src/messages.js).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from '../src/http.js'
import { errorMessage } from '../src/messages.js'

const NOT_FOUND =
  'Aucune inférence réussie ne porte cet identifiant. Utilisez l’inference_id renvoyé par une réponse 200 de POST /predict.'

test('le message de l’API est affiché tel quel', () => {
  assert.equal(errorMessage(new ApiError({ status: 404, code: 'NOT_FOUND', detail: NOT_FOUND })), NOT_FOUND)
})

test('sans message de l’API, un texte clair, jamais vide ni « undefined »', () => {
  for (const error of [
    new Error('boom'),
    new ApiError({ status: 500, code: 'INTERNAL_ERROR', detail: '' }),
    new ApiError({ status: 500, code: 'INTERNAL_ERROR', detail: '   ' }),
    new ApiError({ status: 500, code: 'INTERNAL_ERROR', detail: 42 }),
    null,
    undefined,
  ]) {
    const message = errorMessage(error)
    assert.match(message, /^Erreur inattendue dans l’interface\./)
  }
})
