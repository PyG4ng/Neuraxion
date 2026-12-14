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

// version : model_version de la réponse (une chaîne pour une promotion, null pour un refus) ;
// after : le modèle relu dans GET /health après la réponse.
function training(id, status, after, version = null) {
  return { kind: 'training', id, response: { status, model_version: version }, after }
}

const served = (version) => ({ name: 'credit-default', version, decision_threshold: 0.38 })

// Ligne de base des repères de la première rangée, sur la ligne des 100 %.
const TOP_ROW = CHART.top + 5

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

test('une promotion servie porte le repère de sa version, écrit du côté où il a la place', () => {
  const entries = [
    training(1, 'promoted', served('2'), '2'),
    ...Array.from({ length: 6 }, (_, index) => prediction(index + 2, 0.2, 0.38)),
    training(8, 'promoted', served('3'), '3'),
  ]
  const columns = chartColumns(entries)
  const [first, last] = [columns[0], columns.at(-1)]
  // À gauche du milieu, le texte part vers la droite du losange ; à droite, vers la gauche.
  assert.ok(first.x < (CHART.left + CHART.right) / 2)
  assert.deepEqual(first.served, { version: '2', text: 'version 2 en service', x: first.x + 14, y: TOP_ROW, anchor: 'start' })
  assert.ok(last.x > (CHART.left + CHART.right) / 2)
  assert.deepEqual(last.served, { version: '3', text: 'version 3 en service', x: last.x - 14, y: TOP_ROW, anchor: 'end' })
})

test('au milieu exact du tracé, le repère part vers la droite', () => {
  const entries = Array.from({ length: 9 }, (_, index) => prediction(index + 1, 0.2, 0.38))
  entries[4] = training(5, 'promoted', served('2'), '2')
  const middle = chartColumns(entries)[4]
  assert.equal(middle.x, (CHART.left + CHART.right) / 2)
  assert.deepEqual(middle.served, { version: '2', text: 'version 2 en service', x: middle.x + 14, y: TOP_ROW, anchor: 'start' })
})

// Rangée de chaque repère, de gauche à droite : 0 sur la ligne des 100 %, 1 juste dessous...
const rows = (columns) => columns.filter((column) => column.served).map((column) => (column.served.y - TOP_ROW) / 18)

test('deux promotions qui se suivent : le premier repère descend d’une rangée, sans cacher le losange suivant', () => {
  // La séance de la capture : deux demandes, puis rapide (version 6) et default (version 7).
  const columns = chartColumns([
    prediction(1, 0.02, 0.38),
    prediction(2, 0.02, 0.38),
    training(3, 'promoted', served('6'), '6'),
    training(4, 'promoted', served('7'), '7'),
  ])
  assert.equal(columns[2].served.y, TOP_ROW + 18)
  assert.equal(columns[2].served.text, 'version 6 en service')
  assert.equal(columns[3].served.y, TOP_ROW)
})

test('un repère qui couvrirait le losange d’un refus descend aussi', () => {
  const columns = chartColumns([training(1, 'promoted', served('2'), '2'), training(2, 'rejected', served('2'), null)])
  assert.deepEqual(rows(columns), [1])
})

test('à droite du milieu, le repère écrit vers la gauche évite le losange d’avant', () => {
  const entries = Array.from({ length: 8 }, (_, index) => prediction(index + 1, 0.2, 0.38))
  entries[4] = training(5, 'promoted', served('4'), '4')
  entries[5] = training(6, 'promoted', served('5'), '5')
  const columns = chartColumns(entries)
  assert.deepEqual(columns[4].served, { version: '4', text: 'version 4 en service', x: columns[4].x - 14, y: TOP_ROW, anchor: 'end' })
  assert.deepEqual(columns[5].served, { version: '5', text: 'version 5 en service', x: columns[5].x - 14, y: TOP_ROW + 18, anchor: 'end' })
})

test('trois promotions de suite : chaque repère prend la première rangée libre', () => {
  const columns = chartColumns([
    training(1, 'promoted', served('2'), '2'),
    training(2, 'promoted', served('3'), '3'),
    training(3, 'promoted', served('4'), '4'),
  ])
  assert.deepEqual(rows(columns), [1, 2, 0])
})

test('un losange touché par son bord seulement fait aussi descendre le repère', () => {
  // 12 points : le losange de la 3e colonne est à 152,7 unités, son bord gauche à 142,7, alors que
  // le texte du repère de la 1re colonne finit à 144.
  const entries = Array.from({ length: 12 }, (_, index) => prediction(index + 1, 0.2, 0.38))
  entries[0] = training(1, 'promoted', served('2'), '2')
  entries[2] = training(3, 'rejected', served('2'), null)
  assert.deepEqual(rows(chartColumns(entries)), [1])
})

test('deux repères éloignés restent sur la ligne des 100 %', () => {
  const entries = Array.from({ length: 8 }, (_, index) => prediction(index + 1, 0.2, 0.38))
  entries[0] = training(1, 'promoted', served('2'), '2')
  entries[3] = training(4, 'promoted', served('3'), '3')
  assert.deepEqual(rows(chartColumns(entries)), [0, 0])
})

test('deux repères de la même rangée gardent au moins 8 unités entre eux', () => {
  // 31 points : un repère vers la droite à la 11e colonne, un vers la gauche à la 21e. Leurs
  // losanges sont libres, mais 7,4 unités seulement sépareraient les deux textes.
  const entries = Array.from({ length: 31 }, (_, index) => prediction(index + 1, 0.2, 0.38))
  entries[10] = training(11, 'promoted', served('2'), '2')
  entries[20] = training(21, 'promoted', served('3'), '3')
  const columns = chartColumns(entries)
  assert.deepEqual([columns[10].served.anchor, columns[20].served.anchor], ['start', 'end'])
  assert.deepEqual(rows(columns), [0, 1])
})

test('séance très chargée : sans rangée libre, le repère va dans la quatrième, jamais plus bas', () => {
  const columns = chartColumns(Array.from({ length: 20 }, (_, index) => training(index + 1, 'promoted', served(String(index + 2)), String(index + 2))))
  const found = rows(columns)
  assert.equal(found.length, 20)
  // Le 4e touche les trois repères d'avant, chacun dans sa rangée : il va dans la dernière.
  assert.deepEqual(found.slice(0, 4), [1, 2, 3, 3])
  assert.ok(found.every((row) => Number.isInteger(row) && row >= 0 && row <= 3))
})

test('pas de repère quand la version promue ne répond pas aux demandes', () => {
  const columns = chartColumns([
    // GET /health n'a pas pu être relu après la réponse.
    training(1, 'promoted', undefined, '2'),
    training(2, 'promoted', null, '2'),
    // GET /health sert encore l'ancienne version.
    training(3, 'promoted', served('1'), '2'),
    // Réponse sans version : rien à écrire, même si /health n'en donne pas non plus.
    { kind: 'training', id: 4, response: { status: 'promoted' }, after: { name: 'credit-default' } },
    training(5, 'promoted', served(null), null),
  ])
  assert.deepEqual(
    columns.map((column) => column.served),
    [null, null, null, null, null],
  )
  assert.ok(columns.every((column) => column.promoted === true))
})

test('ni un refus ni une prédiction ne portent de repère de version', () => {
  const columns = chartColumns([
    prediction(1, 0.2, 0.38),
    training(2, 'rejected', served('1'), null),
    // Même si la réponse d'un refus portait la version servie, ce n'est pas un changement de modèle.
    training(3, 'rejected', served('1'), '1'),
  ])
  assert.deepEqual(
    columns.map((column) => column.served),
    [null, null, null],
  )
})
