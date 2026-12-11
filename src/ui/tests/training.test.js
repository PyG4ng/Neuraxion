// Préréglages, clé et verdict de l'onglet Entraînement (src/ui/src/training.js).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PRESETS, checkTrainingKey, trainingVerdict } from '../src/training.js'

const V3 = { name: 'credit-default', version: '3', decision_threshold: 0.31 }
const V4 = { name: 'credit-default', version: '4', decision_threshold: 0.62 }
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
const REJECTED = {
  status: 'rejected',
  run_id: '0f9e8d7c6b5a49382716f5e4d3c2b1a0',
  metric_name: 'roc_auc',
  metric_value: 0.587,
  promotion_threshold: 0.6502,
  promoted: false,
  model_version: null,
  decision_threshold: 0.5,
}

test('les trois préréglages du contrat, dans l’ordre de docs/api.md', () => {
  const api = readFileSync(new URL('../../../docs/api.md', import.meta.url), 'utf8')
  assert.deepEqual(
    PRESETS.map((preset) => preset.id),
    ['default', 'rapide', 'faible'],
  )
  for (const preset of PRESETS) assert.ok(api.includes(`\`${preset.id}\``), preset.id)
})

test('modèle promu : les textes de l’écran B3', () => {
  assert.deepEqual(trainingVerdict(PROMOTED, V3, V4), {
    promoted: true,
    title: 'Modèle promu',
    sentence: 'credit-default, version 4, remplace la version 3.',
    metricLabel: 'ROC-AUC sur les prêts de 2014',
    metric: '0,6690',
    reached: true,
    promotionThreshold: '0,6502',
    decisionThreshold: '62 %',
  })
})

test('modèle refusé : les textes de l’écran B4, sans nouveau seuil de décision', () => {
  assert.deepEqual(trainingVerdict(REJECTED, V4, V4), {
    promoted: false,
    title: 'Modèle refusé',
    sentence: 'Le modèle en service reste credit-default, version 4.',
    metricLabel: 'ROC-AUC sur les prêts de 2014',
    metric: '0,5870',
    reached: false,
    promotionThreshold: '0,6502',
    decisionThreshold: null,
  })
})

test('verdict : le statut de l’API décide, la pastille ne fait que comparer', () => {
  // Refusé au-dessus du seuil (variables différentes du contrat, docs/api.md) : refusé quand même.
  const above = trainingVerdict({ ...REJECTED, metric_value: 0.7 }, V3, V3)
  assert.equal(above.title, 'Modèle refusé')
  assert.equal(above.reached, true)
  // Égalité : le seuil est atteint.
  assert.equal(trainingVerdict({ ...PROMOTED, metric_value: 0.6502 }, V3, V4).reached, true)
  assert.equal(trainingVerdict({ ...REJECTED, metric_value: 0.6501 }, V3, V3).reached, false)
})

test('verdict sans modèle connu avant ou après : rien n’est inventé', () => {
  assert.equal(trainingVerdict(PROMOTED, null, V4).sentence, 'credit-default, version 4 est maintenant en service.')
  assert.equal(trainingVerdict(PROMOTED, null, null).sentence, 'La version 4 est maintenant en service.')
  // GET /health relu donne une autre version : son nom n'est pas pris.
  assert.equal(
    trainingVerdict(PROMOTED, V3, { name: 'autre', version: '9' }).sentence,
    'credit-default, version 4, remplace la version 3.',
  )
  assert.equal(trainingVerdict(REJECTED, null, null).sentence, 'Aucun modèle n’est en service.')
  assert.equal(trainingVerdict({ ...REJECTED, metric_name: 'pr_auc' }, V3, V3).metricLabel, 'pr_auc')
})

test('modèle refusé : le modèle lu après la réponse fait foi, sinon celui lu au lancement', () => {
  // État inconnu au lancement, GET /health relu ensuite.
  assert.equal(trainingVerdict(REJECTED, null, V3).sentence, 'Le modèle en service reste credit-default, version 3.')
  // GET /health injoignable après la réponse.
  assert.equal(trainingVerdict(REJECTED, V3, null).sentence, 'Le modèle en service reste credit-default, version 3.')
})

test('clé : vide ou faite d’espaces, elle ne part pas', () => {
  for (const key of ['', '   ', '\t', undefined, null, 42]) {
    assert.equal(checkTrainingKey(key), 'champ obligatoire manquant', String(key))
  }
})

test('clé : un caractère que fetch ne peut pas mettre dans un en-tête est refusé avant l’envoi', () => {
  for (const key of ['clé-secrète', 'abcé', 'abc\n', 'abc\u0000', 'ab😀', 'a b']) {
    assert.match(checkTrainingKey(key), /ASCII/, JSON.stringify(key))
  }
  for (const key of ['s3cr3t', 'Ab-_.~!@#$%^&*()', 'avec espace', 'x']) {
    assert.equal(checkTrainingKey(key), null, key)
  }
})
