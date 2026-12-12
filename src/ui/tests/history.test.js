// Points de la séance (src/ui/src/history.js) : les demandes du Suivi, et la version en service
// après un entraînement, pour l'Espace technique.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pointDetail, pointSummary, predictionEntry, trainingEntry } from '../src/history.js'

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
  promoted: true,
  model_version: '4',
  decision_threshold: 0.62,
}
const REJECTED = { ...PROMOTED, status: 'rejected', promoted: false, model_version: null, metric_value: 0.587 }
const at = new Date('2026-12-10T09:20:05Z')

// Les demandes de la séance de l'écran C2 du kit de design ; deux entraînements ont eu lieu entre
// la troisième et la quatrième, ils sont dans l'Espace technique.
const requests = [
  predictionEntry(1, prediction('prudent', 0.0883)),
  predictionEntry(2, prediction('moyen', 0.1885)),
  predictionEntry(3, prediction('risque', 0.7084)),
  predictionEntry(6, prediction('moyen', 0.1885, '4', 0.62)),
]

test('journal du Suivi : le niveau de risque de chaque demande, jamais « accordé » ni « refusé »', () => {
  assert.deepEqual(
    requests.map((entry, index) =>
      pointSummary(entry, index === 1 ? { feedback: 'agree', comment: 'Dossier solide.' } : undefined),
    ),
    [
      { marker: 'approved', title: 'Prudent', line: 'risque faible · 8,83\u00a0%', feedback: null },
      { marker: 'approved', title: 'Moyen', line: 'risque faible · 18,85\u00a0%', feedback: 'avis\u00a0: d’accord' },
      { marker: 'rejected', title: 'Risqué', line: 'risque élevé · 70,84\u00a0%', feedback: null },
      { marker: 'approved', title: 'Moyen', line: 'risque faible · 18,85\u00a0%', feedback: null },
    ],
  )
})

test('point d’une prédiction : heure de la ligne en base, sinon heure d’envoi', () => {
  assert.equal(requests[0].at.toISOString(), '2026-12-10T09:17:08.123Z')
  const noDate = prediction(null, 0.2)
  noDate.response.created_at = 'pas une date'
  assert.equal(predictionEntry(9, noDate).at, noDate.sentAt)
  assert.equal(pointSummary(predictionEntry(9, noDate)).title, 'Nouveau dossier')
})

test('détail d’une demande : chaque valeur à part, sans détail technique', () => {
  assert.deepEqual(pointDetail(requests[2]), {
    approved: false,
    file: 'Risqué',
    level: 'Risque de défaut élevé',
    probability: '70,84 %',
    threshold: '31 %',
    reference: 'b3e9d0c4-7a21-4f6e-8d53-2c9a1e0f4b77',
    feedback: 'Aucun',
  })
  assert.equal(pointDetail(requests[0]).level, 'Risque de défaut faible')
  assert.equal(pointDetail(requests[1], { feedback: 'agree', comment: null }).feedback, 'D’accord')
  assert.equal(pointDetail(requests[1], { feedback: 'disagree', comment: null }).feedback, 'Pas d’accord')
  // Le commentaire n'est pas recopié dans le Suivi : il dit seulement qu'il y en a un.
  const commented = { feedback: 'disagree', comment: 'Revenus stables depuis dix ans.' }
  assert.equal(pointDetail(requests[1], commented).feedback, 'Pas d’accord, avec un commentaire')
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
