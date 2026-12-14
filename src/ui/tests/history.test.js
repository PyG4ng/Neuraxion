// Frise de l'onglet Historique (src/ui/src/history.js).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bandLabel, pointDetail, pointSummary, predictionEntry, trainingEntry, versionBands } from '../src/history.js'

const V3 = { name: 'credit-default', version: '3', decision_threshold: 0.31 }
const V4 = { name: 'credit-default', version: '4', decision_threshold: 0.62 }

function prediction(profile, probability, version = '3', threshold = 0.31) {
  return {
    response: {
      inference_id: 'b3e9d0c4-7a21-4f6e-8d53-2c9a1e0f4b77',
      created_at: '2026-12-10T09:17:08.123456Z',
      default_probability: probability,
      decision: probability >= threshold ? 'reject' : 'approve',
      decision_threshold: threshold,
      model_name: 'credit-default',
      model_version: version,
    },
    payload: {},
    profile,
    sentAt: new Date('2026-12-10T09:17:07Z'),
  }
}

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
const REJECTED = { ...PROMOTED, status: 'rejected', promoted: false, model_version: null, metric_value: 0.587 }
const at = new Date('2026-12-10T09:20:05Z')

// La séance de l'écran C2 du kit de design.
const session = [
  predictionEntry(1, prediction('prudent', 0.0883)),
  predictionEntry(2, prediction('moyen', 0.1885)),
  predictionEntry(3, prediction('risque', 0.7084)),
  trainingEntry(4, { preset: 'rapide', response: PROMOTED, before: V3, after: V4, finishedAt: at }),
  trainingEntry(5, { preset: 'faible', response: REJECTED, before: V4, after: V4, finishedAt: at }),
  predictionEntry(6, prediction('moyen', 0.1885, '4', 0.62)),
]

test('bandeaux de version : 3 puis 4, comme sur l’écran C2', () => {
  assert.deepEqual(versionBands(session), [
    { version: '3', from: 0, to: 2 },
    { version: '4', from: 3, to: 5 },
  ])
  assert.equal(bandLabel('4'), 'Modèle en service\u00a0: version 4')
  assert.equal(bandLabel(null), 'Modèle en service\u00a0: aucun')
  assert.equal(bandLabel(undefined), 'Modèle en service\u00a0: inconnu')
  assert.deepEqual(versionBands([]), [])
})

test('bandeaux : une version qui revient ouvre un nouveau bandeau', () => {
  const back = [session[0], session[3], predictionEntry(7, prediction('moyen', 0.2, '3'))]
  assert.deepEqual(
    versionBands(back).map((band) => [band.version, band.from, band.to]),
    [
      ['3', 0, 0],
      ['4', 1, 1],
      ['3', 2, 2],
    ],
  )
})

test('points : les textes de l’écran C2', () => {
  assert.deepEqual(
    session.map((entry, index) =>
      pointSummary(entry, index === 1 ? { feedback: 'agree', comment: 'Dossier solide.' } : undefined),
    ),
    [
      { marker: 'approved', title: 'Prudent', line: 'accordé · 8,83\u00a0%', feedback: null },
      { marker: 'approved', title: 'Moyen', line: 'accordé · 18,85\u00a0%', feedback: 'avis\u00a0: d’accord' },
      { marker: 'rejected', title: 'Risqué', line: 'refusé · 70,84\u00a0%', feedback: null },
      { marker: 'promoted', title: 'Entraînement rapide', line: 'promu · version 4', feedback: null },
      { marker: 'model-rejected', title: 'Entraînement faible', line: 'refusé', feedback: null },
      { marker: 'approved', title: 'Moyen', line: 'accordé · 18,85\u00a0%', feedback: null },
    ],
  )
})

test('point d’une prédiction : heure de la ligne en base, sinon heure d’envoi', () => {
  assert.equal(session[0].at.toISOString(), '2026-12-10T09:17:08.123Z')
  const noDate = prediction(null, 0.2)
  noDate.response.created_at = 'pas une date'
  assert.equal(predictionEntry(9, noDate).at, noDate.sentAt)
  assert.equal(pointSummary(predictionEntry(9, noDate)).title, 'Nouveau dossier')
})

test('détail d’une prédiction : le texte de l’écran C2', () => {
  assert.deepEqual(pointDetail(session[2], '10:17:08'), {
    approved: false,
    title: 'Risqué · Prêt refusé · 10:17:08',
    text: 'Risque estimé 70,84\u00a0%, pour une limite acceptée de 31\u00a0%. Modèle credit-default, version 3.',
    code: 'b3e9d0c4-7a21-4f6e-8d53-2c9a1e0f4b77',
    codeLabel: null,
    feedback: 'Avis\u00a0: aucun',
  })
  const disagree = { feedback: 'disagree', comment: null }
  assert.equal(pointDetail(session[1], '10:15:42', disagree).feedback, 'Avis\u00a0: pas d’accord')
  // Le commentaire n'est pas recopié dans la frise : elle dit seulement qu'il y en a un.
  const commented = { feedback: 'disagree', comment: 'Revenus stables depuis dix ans.' }
  assert.equal(pointDetail(session[1], '10:15:42', commented).feedback, 'Avis\u00a0: pas d’accord, avec un commentaire')
})

test('détail d’un entraînement : préréglage, verdict, ROC-AUC, seuil, modèle à battre et run', () => {
  assert.deepEqual(pointDetail(session[3], '10:20:05'), {
    promoted: true,
    title: 'Entraînement rapide · Modèle promu · 10:20:05',
    text:
      'ROC-AUC sur les prêts de 2014\u00a0: 0,6690, seuil de promotion\u00a0: 0,6502, ' +
      'modèle en service à battre\u00a0: 0,6598. credit-default, version 4, remplace la version 3.',
    code: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    codeLabel: 'Run MLflow',
    feedback: null,
  })
  assert.equal(pointDetail(session[4], '10:24:40').title, 'Entraînement faible · Modèle refusé · 10:24:40')
  // Premier entraînement, sans modèle à battre : le détail ne cite que le seuil.
  const first = { ...PROMOTED, champion_metric_value: null }
  const entry = trainingEntry(10, { preset: 'default', response: first, before: null, after: V4, finishedAt: at })
  assert.equal(
    pointDetail(entry, '10:20:05').text,
    'ROC-AUC sur les prêts de 2014\u00a0: 0,6690, seuil de promotion\u00a0: 0,6502. ' +
      'credit-default, version 4 est maintenant en service.',
  )
})

test('version d’un entraînement : celle relue dans GET /health après la réponse', () => {
  const entry = (response, before, after) => trainingEntry(8, { preset: 'rapide', response, before, after, finishedAt: at })
  assert.equal(entry(PROMOTED, V3, V4).version, '4')
  // Promu mais pas rechargé : l'API répond 200 promoted et /predict garde la version 3, ou plus rien.
  assert.equal(entry(PROMOTED, V3, V3).version, '3')
  assert.equal(entry(PROMOTED, V3, null).version, null)
  assert.equal(entry(REJECTED, V4, V4).version, '4')
  assert.equal(entry(REJECTED, V4, null).version, null)
})

test('version d’un entraînement : sans relecture de GET /health, elle est inconnue, jamais supposée', () => {
  const entry = (response, before) => trainingEntry(9, { preset: 'faible', response, before, after: undefined, finishedAt: at })
  // Une promotion n'est pas toujours servie : la version promue n'est pas donnée pour la version en service.
  assert.equal(entry(PROMOTED, V3).version, undefined)
  assert.equal(entry(REJECTED, V4).version, undefined)
  assert.equal(entry(REJECTED, null).version, undefined)
})

test('détail d’un entraînement promu mais pas rechargé : la frise le dit aussi', () => {
  const entry = trainingEntry(11, { preset: 'rapide', response: PROMOTED, before: V3, after: V3, finishedAt: at })
  assert.equal(
    pointDetail(entry, '10:20:05').text,
    'ROC-AUC sur les prêts de 2014\u00a0: 0,6690, seuil de promotion\u00a0: 0,6502, ' +
      'modèle en service à battre\u00a0: 0,6598. ' +
      'credit-default, version 4, est promue dans le registre, mais l’API n’a pas pu la charger. ' +
      'Les demandes de prêt utilisent encore la version 3.',
  )
})
