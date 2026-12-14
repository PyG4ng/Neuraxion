// Préréglages, clé et verdict de l'onglet Entraînement (src/ui/src/training.js).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  DEFAULT_PRESET,
  PRESETS,
  checkTrainingKey,
  keyRefused,
  modelAtLaunch,
  presetLabel,
  servedMetric,
  servedPromotion,
  trainingVerdict,
} from '../src/training.js'
import { servedModel } from '../src/health.js'

const V3 = { name: 'credit-default', version: '3', decision_threshold: 0.31 }
const V4 = { name: 'credit-default', version: '4', decision_threshold: 0.62 }
// La version 4 bat la version 3 (0,6598) ; le refus est sous le seuil, face à la version 4.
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

test('les trois préréglages du contrat, dans l’ordre de docs/api.md', () => {
  const api = readFileSync(new URL('../../../docs/api.md', import.meta.url), 'utf8')
  assert.deepEqual(
    PRESETS.map((preset) => preset.id),
    ['default', 'rapide', 'faible'],
  )
  for (const preset of PRESETS) assert.ok(api.includes(`\`${preset.id}\``), preset.id)
})

test('le résultat attendu de chaque préréglage est celui de docs/api.md, avec sa raison', () => {
  const api = readFileSync(new URL('../../../docs/api.md', import.meta.url), 'utf8')
  for (const preset of PRESETS) {
    const row = api.split('\n').find((line) => line.startsWith(`| \`${preset.id}\` |`))
    assert.ok(row.split('|')[3].trim().startsWith(`${preset.expected} :`), preset.id)
    assert.ok(preset.why.length > 0, preset.id)
  }
  // Face au modèle entraîné au démarrage, aucun préréglage ne le remplace : chacun dit pourquoi.
  assert.deepEqual(
    PRESETS.map((preset) => [preset.expected, preset.why]),
    [
      ['refusé', 'même score que le modèle en service'],
      ['refusé', 'moins bon que le modèle en service'],
      ['refusé', 'sous le seuil de promotion'],
    ],
  )
})

test('chaque préréglage a un nom à l’écran ; un préréglage inconnu garde son nom d’API', () => {
  assert.deepEqual(PRESETS.map((preset) => presetLabel(preset.id)), ['Complet', 'Rapide', 'Volontairement faible'])
  assert.equal(presetLabel('nouveau'), 'nouveau')
})

test('métrique du modèle en service : connue seulement si un entraînement de la séance a promu cette version', () => {
  const promoted = (version, metric_value) => ({
    response: { status: 'promoted', model_version: version, metric_name: 'roc_auc', metric_value },
  })
  const rejected = { response: { status: 'rejected', model_version: null, metric_name: 'roc_auc', metric_value: 0.587 } }
  const served = { name: 'credit-default', version: '4', decision_threshold: 0.31 }
  assert.equal(servedMetric(served, []), null)
  assert.equal(servedMetric(served, [promoted('3', 0.66), rejected]), null)
  assert.equal(servedMetric(null, [promoted('4', 0.669)]), null)
  assert.deepEqual(servedMetric(served, [promoted('3', 0.66), promoted('4', 0.669), rejected]), {
    label: 'ROC-AUC sur les prêts de 2014',
    value: '0,6690',
  })
  // Deux promotions de la même version (registre remis à zéro pendant la séance) : la dernière compte.
  assert.equal(servedMetric(served, [promoted('4', 0.66), promoted('4', 0.669)]).value, '0,6690')
  // Une métrique que l'interface ne connaît pas garde son nom d'API.
  assert.equal(servedMetric(served, [{ response: { ...promoted('4', 0.7).response, metric_name: 'pr_auc' } }]).label, 'pr_auc')
})

test('à l’arrivée sur l’onglet, default est coché : le préréglage de POST /train sans corps', () => {
  assert.equal(DEFAULT_PRESET, 'default')
  assert.ok(PRESETS.some((preset) => preset.id === DEFAULT_PRESET))
})

test('modèle promu : les textes de l’écran B3', () => {
  assert.deepEqual(trainingVerdict(PROMOTED, V3, V4), {
    promoted: true,
    served: true,
    title: 'Modèle promu',
    sentence: 'credit-default, version 4, remplace la version 3.',
    warning: null,
    metricLabel: 'ROC-AUC sur les prêts de 2014',
    metric: '0,6690',
    reached: true,
    promotionThreshold: '0,6502',
    championMetric: '0,6598',
    refusal: null,
    decisionThreshold: '62 %',
  })
})

test('modèle refusé : les textes de l’écran B4, sans nouveau seuil de décision', () => {
  assert.deepEqual(trainingVerdict(REJECTED, V4, V4), {
    promoted: false,
    served: false,
    title: 'Modèle refusé',
    sentence: 'Le modèle en service reste credit-default, version 4.',
    warning: null,
    metricLabel: 'ROC-AUC sur les prêts de 2014',
    metric: '0,5870',
    reached: false,
    promotionThreshold: '0,6502',
    championMetric: '0,6690',
    refusal: 'threshold',
    decisionThreshold: null,
  })
})

test('verdict : le statut de l’API décide, la pastille ne fait que comparer', () => {
  // Refusé au-dessus du seuil et du modèle en service (variables différentes du contrat,
  // docs/api.md) : refusé quand même.
  const above = trainingVerdict({ ...REJECTED, metric_value: 0.7 }, V3, V3)
  assert.equal(above.title, 'Modèle refusé')
  assert.equal(above.reached, true)
  assert.equal(above.refusal, 'contract')
  // Égalité : le seuil est atteint.
  assert.equal(trainingVerdict({ ...PROMOTED, metric_value: 0.6502, champion_metric_value: null }, V3, V4).reached, true)
  assert.equal(trainingVerdict({ ...REJECTED, metric_value: 0.6501 }, V3, V3).reached, false)
})

test('modèle refusé : la cause est le seuil, puis le modèle en service, puis les variables du contrat', () => {
  const refusal = (metric_value, champion_metric_value) =>
    trainingVerdict({ ...REJECTED, metric_value, champion_metric_value }, V3, V3).refusal
  // Sous le seuil : c'est le seuil qui manque, même face à un modèle en service plus faible.
  assert.equal(refusal(0.6, 0.669), 'threshold')
  assert.equal(refusal(0.6, 0.55), 'threshold')
  // Au-dessus du seuil, mais pas strictement mieux que le modèle en service.
  assert.equal(refusal(0.6598, 0.669), 'champion')
  assert.equal(refusal(0.669, 0.669), 'champion')
  // Au-dessus des deux, ou sans modèle à battre : seules les variables du contrat expliquent le refus.
  assert.equal(refusal(0.68, 0.669), 'contract')
  assert.equal(refusal(0.68, null), 'contract')
  // Promu : aucune cause de refus. Sans modèle à battre, la métrique du modèle en service est null.
  const first = trainingVerdict({ ...PROMOTED, champion_metric_value: null }, null, V4)
  assert.equal(first.refusal, null)
  assert.equal(first.championMetric, null)
})

test('verdict sans modèle connu avant ou après : rien n’est inventé', () => {
  assert.equal(trainingVerdict(PROMOTED, null, V4).sentence, 'credit-default, version 4 est maintenant en service.')
  assert.equal(trainingVerdict(PROMOTED, null, undefined).sentence, 'La version 4 est promue dans le registre.')
  assert.equal(trainingVerdict(REJECTED, null, null).sentence, 'Aucun modèle n’est en service.')
  assert.equal(trainingVerdict(REJECTED, null, undefined).sentence, 'Aucun modèle n’est en service.')
  assert.equal(
    trainingVerdict(REJECTED, undefined, undefined).sentence,
    'Le modèle en service n’a pas pu être relu.',
  )
  assert.equal(trainingVerdict({ ...REJECTED, metric_name: 'pr_auc' }, V3, V3).metricLabel, 'pr_auc')
})

test('promu mais pas rechargé : le verdict dit ce que sert vraiment /predict', () => {
  const verdict = (after, before = V3) => {
    const { title, sentence, warning } = trainingVerdict(PROMOTED, before, after)
    return { title, sentence, warning }
  }
  // /predict garde l'ancienne version.
  assert.deepEqual(verdict(V3), {
    title: 'Modèle promu',
    sentence: 'credit-default, version 4, est promue dans le registre, mais l’API n’a pas pu la charger.',
    warning: 'Les demandes de prêt utilisent encore la version 3.',
  })
  // /predict ne sert plus rien.
  assert.deepEqual(verdict(null), {
    title: 'Modèle promu',
    sentence: 'credit-default, version 4, est promue dans le registre, mais l’API n’a pas pu la charger.',
    warning: 'Aucun modèle n’est en service : les demandes de prêt ne peuvent pas aboutir.',
  })
  // Une autre version que celle d'avant : pas de « encore », et le nom relu n'est pas pris.
  assert.deepEqual(verdict({ name: 'autre', version: '9' }), {
    title: 'Modèle promu',
    sentence: 'credit-default, version 4, est promue dans le registre, mais l’API n’a pas pu la charger.',
    warning: 'Les demandes de prêt utilisent la version 9.',
  })
  assert.equal(verdict(null, null).sentence, 'La version 4 est promue dans le registre, mais l’API n’a pas pu la charger.')
  // GET /health n'a pas répondu : on ne sait pas, et on le dit.
  assert.deepEqual(verdict(undefined), {
    title: 'Modèle promu',
    sentence: 'credit-default, version 4, est promue dans le registre.',
    warning: 'Le modèle en service n’a pas pu être relu : voyez l’état du système, en haut à droite.',
  })
})

test('modèle refusé : le modèle lu après la réponse fait foi, sinon celui lu au lancement', () => {
  // État inconnu au lancement, GET /health relu ensuite.
  assert.equal(trainingVerdict(REJECTED, null, V3).sentence, 'Le modèle en service reste credit-default, version 3.')
  // GET /health injoignable après la réponse.
  assert.equal(trainingVerdict(REJECTED, V3, undefined).sentence, 'Le modèle en service reste credit-default, version 3.')
  // GET /health relu : plus aucun modèle servi.
  assert.equal(trainingVerdict(REJECTED, V3, null).sentence, 'Aucun modèle n’est en service.')
  assert.equal(trainingVerdict(REJECTED, V3, V3).warning, null)
})

test('modèle relu après la réponse : servedModel distingue « aucun modèle » de « on ne sait pas »', () => {
  assert.deepEqual(servedModel({ state: 'ok', database: 'ok', model: V4 }), V4)
  assert.deepEqual(servedModel({ state: 'no-database', database: 'unavailable', model: V4 }), V4)
  assert.equal(servedModel({ state: 'no-model', database: 'ok', model: null }), null)
  assert.equal(servedModel({ state: 'no-database', database: 'unavailable', model: null }), null)
  for (const state of ['unreachable', 'unknown', 'checking']) {
    assert.equal(servedModel({ state, database: null, model: null }), undefined, state)
  }
  assert.equal(servedModel(undefined), undefined)
})

test('modèle au lancement : celui que GET /health relit, sinon celui du voyant', () => {
  // Le voyant montre encore la version 3, un entraînement lancé par curl a promu la 4.
  assert.deepEqual(modelAtLaunch(V4, V3), V4)
  assert.equal(modelAtLaunch(null, V3), null)
  assert.deepEqual(modelAtLaunch(undefined, V3), V3)
  assert.equal(modelAtLaunch(undefined, null), null)
  assert.equal(modelAtLaunch(undefined, undefined), undefined)
})

test('un modèle promu n’est dit servi que si l’API sert sa version', () => {
  assert.equal(trainingVerdict(PROMOTED, V3, V4).served, true)
  for (const after of [V3, null, undefined]) assert.equal(trainingVerdict(PROMOTED, V3, after).served, false)
  assert.equal(trainingVerdict(REJECTED, V3, V3).served, false)
})

test('version mise en service : celle de la promotion, seulement si GET /health la sert', () => {
  assert.equal(servedPromotion(PROMOTED, V4), '4')
  // Promue mais pas chargée, aucun modèle, ou modèle pas relu.
  for (const after of [V3, null, undefined]) assert.equal(servedPromotion(PROMOTED, after), null)
  assert.equal(servedPromotion(REJECTED, V4), null)
  // Un refus ne met rien en service, même si sa réponse portait la version servie.
  assert.equal(servedPromotion({ ...REJECTED, model_version: '4' }, V4), null)
  // Sans version dans la réponse, rien n'est écrit, même face à un modèle relu sans version.
  assert.equal(servedPromotion({ ...PROMOTED, model_version: undefined }, { name: 'credit-default' }), null)
  assert.equal(servedPromotion({ ...PROMOTED, model_version: null }, { ...V4, version: null }), null)
})

test('erreurs de lancement : seules 401 et 403 désignent la clé', () => {
  assert.equal(keyRefused({ status: 401, code: 'UNAUTHORIZED' }), true)
  assert.equal(keyRefused({ status: 403, code: 'FORBIDDEN' }), true)
  for (const status of [0, 409, 422, 500, 501, 503, 200]) assert.equal(keyRefused({ status }), false, String(status))
  for (const error of [null, undefined, new Error('x'), { status: '403' }]) assert.equal(keyRefused(error), false)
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
