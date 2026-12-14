// Appels HTTP à l'API (src/ui/src/http.js), avec un faux fetch qui garde chaque appel.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  ApiError,
  checkFeedback,
  checkPrediction,
  checkTraining,
  fetchFeedback,
  fetchHealth,
  fetchPrediction,
  fetchSchema,
  fetchTraining,
} from '../src/http.js'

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

test('une réponse 200 sans résultat exploitable devient une erreur, pas un « Risque de défaut élevé »', async (t) => {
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
      assert.match(error.message, /^Réponse inattendue de l'API, sans résultat exploitable : /)
      // L'interface estime un risque : le message ne parle pas de décision.
      assert.doesNotMatch(error.message, /décision/)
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

// Réponses de POST /train, au format TrainResponse de docs/api.md.
const PROMOTED = {
  status: 'promoted',
  run_id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
  metric_name: 'roc_auc',
  metric_value: 0.669,
  promotion_threshold: 0.6502,
  champion_metric_value: 0.6598,
  promoted: true,
  model_version: '4',
  decision_threshold: 0.62,
}
const REJECTED = {
  status: 'rejected',
  run_id: '0f9e8d7c6b5a49382716f5e4d3c2b1a0',
  metric_name: 'roc_auc',
  metric_value: 0.587,
  promotion_threshold: 0.6502,
  champion_metric_value: 0.669,
  promoted: false,
  model_version: null,
  decision_threshold: 0.5,
}

// Blocs JSON des exemples TrainResponse de docs/api.md. \r? : sous Windows, Git peut extraire le
// fichier avec des fins de ligne CRLF (core.autocrlf=true).
function trainExamples() {
  const doc = readFileSync(new URL('../../../docs/api.md', import.meta.url), 'utf8')
  const blocks = [...doc.matchAll(/<!-- exemple: TrainResponse -->\s*```json\r?\n([\s\S]*?)\r?\n```/g)]
  return blocks.map((block) => JSON.parse(block[1]))
}

test('GET /health : l’état est demandé à /api/health, sans corps', async (t) => {
  const health = { status: 'ok', database: 'ok', model: null }
  const calls = fakeFetch(t, () => Response.json(health))
  assert.deepEqual(await fetchHealth(), health)
  assert.equal(calls[0].url, '/api/health')
  assert.equal(calls[0].options.method, undefined)
})

test('un appel sans réponse est abandonné, sauf POST /train qui dure plusieurs minutes', async (t) => {
  const calls = fakeFetch(t, () => Response.json(PROMOTED))
  await fetchHealth()
  await fetchTraining('rapide', 'cle-secrete')
  assert.ok(calls[0].options.signal instanceof AbortSignal)
  assert.equal(calls[1].options.signal, undefined)
  assert.equal(calls[1].options.timeout, undefined)
})

test('un appel abandonné faute de réponse donne « L’API ne répond pas »', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new DOMException('The operation timed out.', 'TimeoutError')
  })
  await assert.rejects(fetchHealth(), { code: 'API_UNREACHABLE', status: 0 })
})

test('délai dépassé pendant la lecture du corps d’une 200 : « L’API ne répond pas », pas « Réponse inattendue »', async (t) => {
  t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort())
  t.mock.method(globalThis, 'fetch', async () => new Response('{"status": "ok", "data', { status: 200 }))
  await assert.rejects(fetchHealth(), { code: 'API_UNREACHABLE', status: 0 })
})

test('POST /train : le préréglage part en JSON, la clé dans l’en-tête X-API-Key', async (t) => {
  const calls = fakeFetch(t, () => Response.json(PROMOTED))
  assert.deepEqual(await fetchTraining('rapide', 'cle-secrete'), PROMOTED)
  const [{ url, options }] = calls
  assert.equal(url, '/api/train')
  assert.equal(options.method, 'POST')
  assert.equal(options.headers['X-API-Key'], 'cle-secrete')
  assert.equal(options.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(options.body), { preset: 'rapide' })
  assert.doesNotMatch(options.body, /cle-secrete/)
})

test('POST /train : les réponses données en exemple par docs/api.md sont acceptées', () => {
  const examples = trainExamples()
  // Une promotion, un refus face au modèle en service, un refus sous le seuil.
  assert.equal(examples.length, 3)
  for (const example of examples) assert.deepEqual(checkTraining(example), example)
  assert.deepEqual(checkTraining(PROMOTED), PROMOTED)
  assert.deepEqual(checkTraining(REJECTED), REJECTED)
  // Sans modèle à battre, la métrique du modèle en service vaut null.
  const first = { ...PROMOTED, champion_metric_value: null }
  assert.deepEqual(checkTraining(first), first)
})

test('POST /train : une réponse 200 incomplète ou incohérente devient une erreur, pas un verdict', async (t) => {
  const broken = [
    null,
    [],
    {},
    { ...PROMOTED, status: 'ok' },
    { ...PROMOTED, promoted: false },
    { ...REJECTED, promoted: true },
    { ...PROMOTED, promoted: 'true' },
    { ...PROMOTED, run_id: '' },
    { ...PROMOTED, run_id: undefined },
    { ...PROMOTED, metric_name: null },
    { ...PROMOTED, metric_value: '0.669' },
    { ...PROMOTED, metric_value: Number.NaN },
    { ...PROMOTED, promotion_threshold: undefined },
    { ...PROMOTED, champion_metric_value: undefined },
    { ...REJECTED, champion_metric_value: '0.669' },
    { ...REJECTED, champion_metric_value: Number.NaN },
    { ...PROMOTED, decision_threshold: 1.2 },
    { ...PROMOTED, decision_threshold: null },
    { ...PROMOTED, model_version: null },
    { ...PROMOTED, model_version: 4 },
    { ...PROMOTED, model_version: '04' },
    { ...REJECTED, model_version: '4' },
    { ...REJECTED, model_version: undefined },
  ]
  for (const body of broken) {
    assert.throws(() => checkTraining(body), { code: 'UNEXPECTED_RESPONSE', status: 200 }, JSON.stringify(body))
  }
  fakeFetch(t, () => Response.json({ ...PROMOTED, promoted: false }))
  await assert.rejects(fetchTraining('default', 'cle'), { code: 'UNEXPECTED_RESPONSE' })
})

test('POST /train : une erreur de l’API garde son code et son message (401, 403, 409)', async (t) => {
  const errors = [
    [401, 'UNAUTHORIZED', "Authentification requise : envoyez la clé d'entraînement dans l'en-tête X-API-Key."],
    [403, 'FORBIDDEN', 'Clé X-API-Key refusée : elle est fausse.'],
    [409, 'TRAINING_IN_PROGRESS', 'Un entraînement est déjà en cours. Réessayez quand il sera terminé.'],
  ]
  for (const [status, code, detail] of errors) {
    fakeFetch(t, () => Response.json({ detail, code, errors: null }, { status }))
    await assert.rejects(fetchTraining('default', 'cle'), { status, code, message: detail })
    t.mock.restoreAll()
  }
})

const INFERENCE = '6f1c2a7e-3b4d-4c8a-9e21-5d7f0a1b2c3d'

test('POST /feedback : l’inférence et l’avis partent en JSON, sans autre champ', async (t) => {
  const calls = fakeFetch(t, () => Response.json({ inference_id: INFERENCE, feedback: 'disagree' }))
  assert.deepEqual(await fetchFeedback(INFERENCE, 'disagree'), { inference_id: INFERENCE, feedback: 'disagree' })
  const [{ url, options }] = calls
  assert.equal(url, '/api/feedback')
  assert.equal(options.method, 'POST')
  assert.deepEqual(JSON.parse(options.body), { inference_id: INFERENCE, feedback: 'disagree' })
})

test('POST /feedback : une réponse qui ne reprend pas l’avis envoyé devient une erreur', () => {
  const broken = [
    null,
    {},
    { inference_id: INFERENCE, feedback: 'agree' },
    { inference_id: INFERENCE, feedback: 'DISAGREE' },
    { inference_id: '00000000-0000-4000-8000-000000000000', feedback: 'disagree' },
    { inference_id: 42, feedback: 'disagree' },
  ]
  for (const body of broken) {
    assert.throws(() => checkFeedback(body, INFERENCE, 'disagree'), { code: 'UNEXPECTED_RESPONSE' }, JSON.stringify(body))
  }
  const upper = { inference_id: INFERENCE.toUpperCase(), feedback: 'agree' }
  assert.deepEqual(checkFeedback(upper, INFERENCE, 'agree'), upper)
})

test('POST /feedback : le commentaire part avec l’avis, sans espaces autour', async (t) => {
  const stored = { inference_id: INFERENCE, feedback: 'disagree', comment: 'Revenus stables.' }
  const calls = fakeFetch(t, () => Response.json(stored))
  assert.deepEqual(await fetchFeedback(INFERENCE, 'disagree', '  Revenus stables.\n'), stored)
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    inference_id: INFERENCE,
    feedback: 'disagree',
    comment: 'Revenus stables.',
  })
})

test('POST /feedback : un commentaire vide n’est pas envoyé, et l’API efface l’ancien', async (t) => {
  const calls = fakeFetch(t, () => Response.json({ inference_id: INFERENCE, feedback: 'agree', comment: null }))
  for (const comment of ['', '   ', '\n\t', null, undefined]) {
    await fetchFeedback(INFERENCE, 'agree', comment)
    assert.deepEqual(JSON.parse(calls.at(-1).options.body), { inference_id: INFERENCE, feedback: 'agree' }, JSON.stringify(comment))
  }
  // Un commentaire qui n'est pas un texte est une erreur de programmation : rien ne part.
  for (const comment of [42, true, ['a'], { a: 1 }, Number.NaN]) {
    await assert.rejects(fetchFeedback(INFERENCE, 'agree', comment), TypeError, String(comment))
  }
  assert.equal(calls.length, 5)
})

test('POST /feedback : le commentaire de la réponse doit être un texte ou null, et null si aucun n’est parti', () => {
  const body = (comment) => ({ inference_id: INFERENCE, feedback: 'agree', comment })
  // Commentaire envoyé : l'API renvoie ce qu'elle a enregistré (elle peut retirer d'autres espaces).
  assert.deepEqual(checkFeedback(body('Bon dossier.'), INFERENCE, 'agree', 'Bon dossier.'), body('Bon dossier.'))
  assert.deepEqual(checkFeedback(body(null), INFERENCE, 'agree', '\u001f'), body(null))
  for (const comment of [undefined, '', 42, ['a'], {}]) {
    assert.throws(() => checkFeedback(body(comment), INFERENCE, 'agree', 'Bon dossier.'), { code: 'UNEXPECTED_RESPONSE' }, String(comment))
  }
  // Aucun commentaire envoyé : la réponse n'en a pas (API d'avant #82) ou vaut null.
  assert.deepEqual(checkFeedback({ inference_id: INFERENCE, feedback: 'agree' }, INFERENCE, 'agree'), {
    inference_id: INFERENCE,
    feedback: 'agree',
  })
  assert.deepEqual(checkFeedback(body(null), INFERENCE, 'agree', '  '), body(null))
  for (const comment of ['Bon dossier.', '', 0]) {
    assert.throws(() => checkFeedback(body(comment), INFERENCE, 'agree', null), { code: 'UNEXPECTED_RESPONSE' }, String(comment))
  }
})

test('POST /feedback : 404 et 503 gardent le message de l’API', async (t) => {
  const detail = 'Aucune inférence réussie ne porte cet identifiant.'
  fakeFetch(t, () => Response.json({ detail, code: 'NOT_FOUND', errors: null }, { status: 404 }))
  await assert.rejects(fetchFeedback(INFERENCE, 'agree'), { status: 404, code: 'NOT_FOUND', message: detail })
})
