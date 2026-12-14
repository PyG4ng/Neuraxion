// Lecture de GET /health pour le voyant (src/ui/src/health.js).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BANNER_TEXTS, CHECKING, HEALTH_LABELS, healthFromError, readHealth, statusRows } from '../src/health.js'
import { ApiError } from '../src/http.js'

const MODEL = { name: 'credit-default', version: '3', decision_threshold: 0.31 }
const OK = { status: 'ok', database: 'ok', model: MODEL }

test('les deux exemples de docs/api.md : tout va bien, puis aucun modèle avant la première promotion', () => {
  assert.deepEqual(readHealth(OK), { state: 'ok', database: 'ok', model: MODEL })
  assert.deepEqual(readHealth({ status: 'degraded', database: 'ok', model: null }), {
    state: 'no-model',
    database: 'ok',
    model: null,
  })
})

test('base indisponible : le voyant le dit, avec ou sans modèle chargé', () => {
  assert.equal(readHealth({ status: 'degraded', database: 'unavailable', model: MODEL }).state, 'no-database')
  assert.deepEqual(readHealth({ status: 'degraded', database: 'unavailable', model: null }), {
    state: 'no-database',
    database: 'unavailable',
    model: null,
  })
})

test('une réponse hors format donne État inconnu, jamais Tout va bien', () => {
  const broken = [
    null,
    undefined,
    'ok',
    42,
    [],
    {},
    { ...OK, status: 'OK' },
    { ...OK, status: undefined },
    { ...OK, database: 'up' },
    { ...OK, model: undefined },
    { ...OK, model: 'credit-default' },
    { ...OK, model: [] },
    { ...OK, model: { ...MODEL, name: '' } },
    { ...OK, model: { ...MODEL, name: 3 } },
    { ...OK, model: { ...MODEL, version: 3 } },
    { ...OK, model: { ...MODEL, version: '03' } },
    { ...OK, model: { ...MODEL, version: 'champion' } },
    { ...OK, model: { ...MODEL, decision_threshold: '0.31' } },
    { ...OK, model: { ...MODEL, decision_threshold: Number.NaN } },
    { ...OK, model: { ...MODEL, decision_threshold: -0.1 } },
    { ...OK, model: { ...MODEL, decision_threshold: 1.5 } },
    // status ne suit pas la base et le modèle
    { status: 'ok', database: 'ok', model: null },
    { status: 'ok', database: 'unavailable', model: MODEL },
    { status: 'degraded', database: 'ok', model: MODEL },
  ]
  for (const body of broken) {
    assert.deepEqual(readHealth(body), { state: 'unknown', database: null, model: null }, JSON.stringify(body))
  }
})

test('le modèle lu ne garde que ses trois champs', () => {
  const health = readHealth({ ...OK, model: { ...MODEL, extra: 'x' }, extra: true })
  assert.deepEqual(health.model, MODEL)
})

test('GET /health sans réponse : API injoignable ; toute autre erreur : état inconnu', () => {
  const unreachable = new ApiError({ status: 0, code: 'API_UNREACHABLE', detail: 'x' })
  assert.deepEqual(healthFromError(unreachable), { state: 'unreachable', database: null, model: null })
  const notFound = new ApiError({ status: 404, code: 'NOT_FOUND', detail: 'x' })
  assert.equal(healthFromError(notFound).state, 'unknown')
  assert.equal(healthFromError(new TypeError('x')).state, 'unknown')
  assert.equal(healthFromError(undefined).state, 'unknown')
})

test('chaque état du voyant a son mot', () => {
  assert.deepEqual(HEALTH_LABELS, {
    checking: 'Vérification…',
    ok: 'Tout va bien',
    'no-model': 'Aucun modèle',
    'no-database': 'Base indisponible',
    unreachable: 'API injoignable',
    unknown: 'État inconnu',
  })
})

test('détail du voyant : une ligne par partie renseignée, avec la forme de son état', () => {
  assert.deepEqual(statusRows(readHealth(OK)), {
    rows: [
      { state: 'ok', text: 'API : joignable' },
      { state: 'ok', text: 'Base de données : disponible' },
      { state: 'ok', text: 'Modèle en service : credit-default, version 3' },
    ],
    threshold: '31\u00a0%',
  })
  assert.deepEqual(statusRows(readHealth({ status: 'degraded', database: 'ok', model: null })).rows.at(-1), {
    state: 'no-model',
    text: 'Modèle en service : aucun',
  })
  const noDatabase = statusRows(readHealth({ status: 'degraded', database: 'unavailable', model: MODEL }))
  assert.deepEqual(
    noDatabase.rows.map((row) => row.state),
    ['ok', 'no-database', 'ok'],
  )
  assert.equal(noDatabase.rows[1].text, 'Base de données : indisponible')
  assert.equal(noDatabase.threshold, '31\u00a0%')
})

test('détail du voyant : sans réponse lisible, ni base ni modèle ne sont supposés', () => {
  assert.deepEqual(statusRows(healthFromError(new ApiError({ code: 'API_UNREACHABLE', detail: '' }))), {
    rows: [{ state: 'unreachable', text: 'API : injoignable' }],
    threshold: null,
  })
  assert.deepEqual(statusRows(readHealth({ status: 'ok' })), {
    rows: [{ state: 'unknown', text: 'API : réponse hors format' }],
    threshold: null,
  })
  assert.deepEqual(statusRows(CHECKING), { rows: [], threshold: null })
})

test('seuil du détail : écrit sans arrondi grossier ni zéro inutile', () => {
  const at = (threshold) =>
    statusRows(readHealth({ ...OK, model: { ...MODEL, decision_threshold: threshold } })).threshold
  assert.equal(at(0.62), '62\u00a0%')
  assert.equal(at(0.315), '31,5\u00a0%')
  assert.equal(at(0.6502), '65,02\u00a0%')
  assert.equal(at(0), '0\u00a0%')
})

test('un bandeau pour chaque état anormal, aucun pour Tout va bien ni pendant la vérification', () => {
  assert.deepEqual(Object.keys(BANNER_TEXTS).sort(), ['no-database', 'no-model', 'unknown', 'unreachable'])
  // Sans base, ce sont les demandes qui ne peuvent pas être enregistrées, pas des décisions.
  assert.equal(
    BANNER_TEXTS['no-database'],
    'La base de données ne répond pas\u00a0: les demandes ne peuvent pas être enregistrées.',
  )
  for (const state of Object.keys(BANNER_TEXTS)) assert.ok(Object.hasOwn(HEALTH_LABELS, state))
})
