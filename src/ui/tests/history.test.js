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
      { marker: 'approved', title: 'Prudent', line: 'risque faible · 8,83\u00a0%', feedback: null },
      { marker: 'approved', title: 'Moyen', line: 'risque faible · 18,85\u00a0%', feedback: 'avis\u00a0: d’accord' },
      { marker: 'rejected', title: 'Risqué', line: 'risque élevé · 70,84\u00a0%', feedback: null },
      { marker: 'promoted', title: 'Entraînement rapide', line: 'promu · version 4', feedback: null },
      { marker: 'model-rejected', title: 'Entraînement faible', line: 'refusé', feedback: null },
      { marker: 'approved', title: 'Moyen', line: 'risque faible · 18,85\u00a0%', feedback: null },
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

const NO_ID = 'L’API n’a pas renvoyé d’identifiant d’inférence lisible.'
const NO_RUN = 'L’API n’a pas renvoyé d’identifiant de run lisible.'
const fact = (detail, label) => detail.facts.find((row) => row.label === label)

test('fiche d’une prédiction : une ligne par valeur, avec le modèle et la ligne en base', () => {
  assert.deepEqual(pointDetail(session[2]), {
    good: false,
    title: 'Risqué',
    level: 'Risque de défaut élevé',
    facts: [
      { label: 'Risque estimé', value: '70,84\u00a0%', note: null },
      { label: 'Seuil de décision', value: '31\u00a0%', note: null },
      { label: 'Modèle', value: 'credit-default, version 3', note: null },
      { label: 'Avis', value: 'Aucun', note: null },
    ],
    code: { label: 'Ligne en base', value: 'b3e9d0c4-7a21-4f6e-8d53-2c9a1e0f4b77', missing: NO_ID },
  })
  // Le modèle est celui qui a répondu à cette demande, pas celui en service maintenant.
  const after = pointDetail(session[5])
  assert.equal(after.good, true)
  assert.equal(after.level, 'Risque de défaut faible')
  assert.equal(fact(after, 'Modèle').value, 'credit-default, version 4')
  assert.equal(fact(after, 'Seuil de décision').value, '62\u00a0%')
})

test('fiche d’une prédiction : l’avis enregistré, sans recopier le commentaire', () => {
  const avis = (feedback) => fact(pointDetail(session[1], feedback), 'Avis').value
  assert.equal(avis(undefined), 'Aucun')
  assert.equal(avis({ feedback: 'agree', comment: null }), 'D’accord')
  assert.equal(avis({ feedback: 'disagree', comment: null }), 'Pas d’accord')
  assert.equal(avis({ feedback: 'disagree', comment: 'Revenus stables depuis dix ans.' }), 'Pas d’accord, avec un commentaire')
  assert.equal(avis({ feedback: 'agree', comment: 'Dossier solide.' }), 'D’accord, avec un commentaire')
})

test('fiche d’une prédiction : un identifiant qui n’est pas un UUID n’est pas proposé à la copie', () => {
  for (const inferenceId of [undefined, null, '', 'abc', 42, 'b3e9d0c4-7a21-4f6e-8d53-2c9a1e0f4b7', ' b3e9d0c4-7a21-4f6e-8d53-2c9a1e0f4b77']) {
    const entry = prediction('moyen', 0.1885)
    entry.response.inference_id = inferenceId
    assert.deepEqual(pointDetail(predictionEntry(7, entry)).code, { label: 'Ligne en base', value: null, missing: NO_ID }, String(inferenceId))
  }
  // Un dossier tapé à la main n'a pas de nom d'exemple.
  assert.equal(pointDetail(predictionEntry(8, prediction(null, 0.2))).title, 'Nouveau dossier')
})

test('fiche d’un entraînement promu : préréglage, verdict, ROC-AUC, seuils, modèle à battre et run', () => {
  assert.deepEqual(pointDetail(session[3]), {
    good: true,
    title: 'Préréglage rapide',
    level: 'Modèle promu',
    facts: [
      { label: 'Métrique', value: 'ROC-AUC sur les prêts de 2014\u00a0: 0,6690', note: null },
      { label: 'Seuil de promotion', value: '0,6502', note: null },
      { label: 'Modèle en service à battre', value: '0,6598', note: null },
      // Le seuil de décision de la version 4 : la ligne du seuil passe de 31 % à 62 % sur le graphique.
      { label: 'Seuil de décision', value: '62\u00a0%', note: null },
      { label: 'Modèle', value: 'credit-default, version 4, remplace la version 3.', note: null },
    ],
    code: { label: 'Run MLflow', value: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', missing: NO_RUN },
  })
})

test('fiche d’un entraînement refusé : le modèle en service ne change pas, pas de seuil de décision', () => {
  const detail = pointDetail(session[4])
  assert.equal(detail.good, false)
  assert.equal(detail.title, 'Préréglage faible')
  assert.equal(detail.level, 'Modèle refusé')
  assert.deepEqual(detail.facts, [
    { label: 'Métrique', value: 'ROC-AUC sur les prêts de 2014\u00a0: 0,5870', note: null },
    { label: 'Seuil de promotion', value: '0,6502', note: null },
    { label: 'Modèle en service à battre', value: '0,6598', note: null },
    { label: 'Modèle', value: 'Le modèle en service reste credit-default, version 4.', note: null },
  ])
})

test('fiche du premier entraînement : sans modèle à battre, pas de ligne pour lui', () => {
  const first = { ...PROMOTED, champion_metric_value: null }
  const entry = trainingEntry(10, { preset: 'default', response: first, before: null, after: V4, finishedAt: at })
  const detail = pointDetail(entry)
  assert.equal(fact(detail, 'Modèle en service à battre'), undefined)
  assert.equal(fact(detail, 'Modèle').value, 'credit-default, version 4 est maintenant en service.')
})

test('fiche d’un entraînement : métrique inconnue sous son nom d’API, run illisible non proposé', () => {
  const response = { ...PROMOTED, metric_name: 'pr_auc', metric_value: 0.7 }
  const entry = (run_id) => trainingEntry(10, { preset: 'default', response: { ...response, run_id }, before: V3, after: V4, finishedAt: at })
  assert.equal(fact(pointDetail(entry('abc')), 'Métrique').value, 'pr_auc\u00a0: 0,7000')
  assert.equal(pointDetail(entry('abc')).title, 'Préréglage default')
  for (const run of [undefined, null, '', 42]) {
    assert.deepEqual(pointDetail(entry(run)).code, { label: 'Run MLflow', value: null, missing: NO_RUN }, String(run))
  }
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

test('fiche d’un entraînement promu mais pas rechargé : la ligne du modèle le dit, avec un avertissement', () => {
  const entry = trainingEntry(11, { preset: 'rapide', response: PROMOTED, before: V3, after: V3, finishedAt: at })
  const detail = pointDetail(entry)
  assert.equal(detail.level, 'Modèle promu')
  // Le seuil est celui de la version promue, même si l'API sert encore l'ancienne.
  assert.equal(fact(detail, 'Seuil de décision').value, '62\u00a0%')
  assert.deepEqual(fact(detail, 'Modèle'), {
    label: 'Modèle',
    value: 'credit-default, version 4, est promue dans le registre, mais l’API n’a pas pu la charger.',
    note: 'Les demandes de prêt utilisent encore la version 3.',
  })
})
