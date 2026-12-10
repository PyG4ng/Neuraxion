// Appels HTTP à l'API (src/ui/src/http.js), avec un faux fetch qui garde chaque appel.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError, checkPrediction, fetchPrediction, fetchSchema } from '../src/http.js'

const DEMANDE = { loan_amnt: 12000, annual_inc: 55000, dti: 18.4, home_ownership: 'RENT' }
const PREDICTION = {
  inference_id: '0b8f3c2e-5d1a-4f6b-9c7e-2a4d6e8f1b3c',
  created_at: '2026-12-08T10:00:00+00:00',
  default_probability: 0.199,
  decision: 'approve',
  decision_threshold: 0.31,
  model_name: 'credit-default',
  model_version: '3',
}

// Remplace fetch le temps d'un test : chaque appel est gardé, la réponse est fournie par respond.
function fakeFetch(t, respond) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    calls.push({ url, options })
    return respond()
  })
  return calls
}

test("POST /predict : la demande part en JSON vers /api/predict, telle quelle, sans enveloppe", async (t) => {
  const calls = fakeFetch(t, () => Response.json(PREDICTION))
  const response = await fetchPrediction(DEMANDE)
  assert.equal(calls.length, 1)
  const [{ url, options }] = calls
  assert.equal(url, '/api/predict')
  assert.equal(options.method, 'POST')
  assert.equal(options.headers['Content-Type'], 'application/json')
  assert.equal(options.body, JSON.stringify(DEMANDE))
  assert.deepEqual(JSON.parse(options.body), DEMANDE)
  assert.deepEqual(response, PREDICTION)
})

test('GET /schema : le formulaire est demandé à /api/schema', async (t) => {
  const schema = { contract_version: 'essai', request_schema: { properties: {} }, examples: {} }
  const calls = fakeFetch(t, () => Response.json(schema))
  assert.deepEqual(await fetchSchema(), schema)
  assert.equal(calls[0].url, '/api/schema')
  assert.equal(calls[0].options.method, undefined)
})

test('une réponse 200 sans décision exploitable devient une erreur, pas un « Prêt refusé »', async (t) => {
  const inexploitables = [
    {},
    { ...PREDICTION, decision: undefined },
    { ...PREDICTION, decision: 'peut-être' },
    { ...PREDICTION, default_probability: '0.2' },
    { ...PREDICTION, default_probability: 1.5 },
    { ...PREDICTION, decision_threshold: null },
    { ...PREDICTION, model_version: undefined },
    // La décision ne suit pas la règle de l'API (refus si probabilité >= seuil).
    { ...PREDICTION, decision: 'reject' },
    { ...PREDICTION, default_probability: 0.31 },
  ]
  for (const body of inexploitables) {
    fakeFetch(t, () => Response.json(body))
    await assert.rejects(fetchPrediction(DEMANDE), (error) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.code, 'UNEXPECTED_RESPONSE')
      assert.match(error.message, /^Réponse inattendue de l'API/)
      return true
    })
    t.mock.restoreAll()
  }
  assert.deepEqual(checkPrediction(PREDICTION), PREDICTION)
})

test("une erreur au format commun garde son code, son message et la liste des champs", async (t) => {
  const erreur = {
    detail: 'La demande ne respecte pas le contrat de données.',
    code: 'VALIDATION_ERROR',
    errors: [{ field: 'loan_amnt', message: 'doit être supérieur ou égal à 1000' }],
  }
  fakeFetch(t, () => Response.json(erreur, { status: 422 }))
  await assert.rejects(fetchPrediction(DEMANDE), (error) => {
    assert.ok(error instanceof ApiError)
    assert.equal(error.status, 422)
    assert.equal(error.code, 'VALIDATION_ERROR')
    assert.equal(error.message, erreur.detail)
    assert.deepEqual(error.errors, erreur.errors)
    return true
  })
})

test("API injoignable, ou relais de Vite en 502 sans le format commun : « L'API ne répond pas »", async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed')
  })
  await assert.rejects(fetchPrediction(DEMANDE), { code: 'API_UNREACHABLE', status: 0 })
  t.mock.restoreAll()

  fakeFetch(t, () => new Response('Bad Gateway', { status: 502 }))
  await assert.rejects(fetchSchema(), (error) => {
    assert.equal(error.code, 'API_UNREACHABLE')
    assert.equal(error.status, 502)
    assert.match(error.message, /^L'API ne répond pas/)
    return true
  })
})
