import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequestTracker } from '../src/requests.js'

test("la réponse d'une demande s'affiche si la saisie n'a pas changé pendant l'envoi", () => {
  const requests = createRequestTracker()
  const request = requests.start()
  assert.equal(requests.isCurrent(request), true)
})

test("une modification de la saisie pendant l'envoi fait ignorer la réponse en cours", () => {
  const requests = createRequestTracker()
  const request = requests.start()
  requests.invalidate()
  assert.equal(requests.isCurrent(request), false)
})

test('de deux demandes successives, seule la dernière peut afficher sa réponse', () => {
  const requests = createRequestTracker()
  const first = requests.start()
  const second = requests.start()
  assert.equal(requests.isCurrent(first), false)
  assert.equal(requests.isCurrent(second), true)
})
