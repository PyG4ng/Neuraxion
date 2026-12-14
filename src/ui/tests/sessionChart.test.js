// Géométrie du graphique de la séance (src/ui/src/sessionChart.js).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHART, chartColumns, chartY } from '../src/sessionChart.js'

function prediction(id, probability, threshold) {
  return {
    kind: 'prediction',
    id,
    prediction: {
      response: {
        default_probability: probability,
        decision_threshold: threshold,
        decision: probability >= threshold ? 'reject' : 'approve',
      },
    },
  }
}

function training(id, status, after) {
  return { kind: 'training', id, response: { status }, after }
}

test('0 est en bas du tracé, 1 en haut, et une part hors bornes reste dans le tracé', () => {
  assert.equal(chartY(0), CHART.bottom)
  assert.equal(chartY(1), CHART.top)
  assert.equal(chartY(0.5), (CHART.bottom + CHART.top) / 2)
  assert.equal(chartY(-1), CHART.bottom)
  assert.equal(chartY(2), CHART.top)
})

test('une prédiction est à la hauteur de sa probabilité, face au seuil qui l’a jugée', () => {
  const [approved, rejected] = chartColumns([prediction(1, 0.091, 0.38), prediction(2, 0.606, 0.38)])
  assert.equal(approved.pointY, chartY(0.091))
  assert.equal(approved.thresholdY, chartY(0.38))
  assert.equal(approved.approved, true)
  assert.equal(rejected.approved, false)
  // Un risque faible est sous le trait du seuil : plus bas sur le dessin, donc un y plus grand.
  assert.ok(approved.pointY > approved.thresholdY)
  assert.ok(rejected.pointY < rejected.thresholdY)
})

test('les colonnes se suivent sans trou, dans l’ordre de la séance', () => {
  const columns = chartColumns([prediction(1, 0.1, 0.3), training(2, 'promoted', null), prediction(3, 0.5, 0.3)])
  assert.deepEqual(
    columns.map((column) => column.id),
    [1, 2, 3],
  )
  assert.equal(columns[0].from, CHART.left)
  assert.equal(columns[1].from, columns[0].to)
  assert.equal(columns[2].from, columns[1].to)
  assert.ok(columns[2].to <= CHART.right)
})

test('une longue séance tient dans le tracé', () => {
  const columns = chartColumns(Array.from({ length: 40 }, (_, index) => prediction(index + 1, 0.2, 0.3)))
  assert.equal(columns.at(-1).to, CHART.right)
})

test('un entraînement n’a pas de point ; son seuil est celui du modèle lu après, s’il est connu', () => {
  const [promoted, rejected] = chartColumns([
    training(1, 'promoted', { name: 'credit-default', version: '2', decision_threshold: 0.38 }),
    training(2, 'rejected', null),
  ])
  assert.equal(promoted.pointY, null)
  assert.equal(promoted.promoted, true)
  assert.equal(promoted.thresholdY, chartY(0.38))
  assert.equal(rejected.promoted, false)
  assert.equal(rejected.thresholdY, null)
})
