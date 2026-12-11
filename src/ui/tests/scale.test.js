// La règle du thème Seuil (src/ui/src/scale.js) : places sur la ligne, graduations, écart au seuil.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { easeOut, marginToThreshold, scalePosition, scaleTicks } from '../src/scale.js'

const NBSP = ' '

test('une probabilité se place en pourcentage de la largeur de la règle', () => {
  assert.equal(scalePosition(0), 0)
  assert.equal(scalePosition(0.091), 9.1)
  assert.equal(scalePosition(0.38), 38)
  assert.equal(scalePosition(1), 100)
})

test('une ROC-AUC se place sur une règle de 0,5 à 1', () => {
  assert.equal(scalePosition(0.5, 0.5, 1), 0)
  assert.equal(scalePosition(0.6502, 0.5, 1), 30.04)
  assert.equal(scalePosition(0.75, 0.5, 1), 50)
})

test('une valeur hors de la règle est ramenée à son bord', () => {
  assert.equal(scalePosition(-0.2), 0)
  assert.equal(scalePosition(1.4), 100)
  assert.equal(scalePosition(0.42, 0.5, 1), 0)
})

test('les graduations sont régulières, bords compris', () => {
  const ticks = scaleTicks(0, 1, 10)
  assert.equal(ticks.length, 11)
  assert.deepEqual(ticks[0], { at: 0, value: 0 })
  assert.deepEqual(ticks.at(-1), { at: 100, value: 1 })
  assert.equal(ticks[5].at, 50)
  assert.deepEqual(
    scaleTicks(0.5, 1, 5).map((tick) => tick.at),
    [0, 20, 40, 60, 80, 100],
  )
})

test('écart à la limite acceptée : en points, du côté que donne la règle de l’API', () => {
  assert.deepEqual(marginToThreshold(0.091, 0.38), { below: true, text: `28,90${NBSP}points sous la limite` })
  assert.deepEqual(marginToThreshold(0.606, 0.38), { below: false, text: `22,60${NBSP}points au-dessus de la limite` })
  assert.deepEqual(marginToThreshold(0.37, 0.38), { below: true, text: `1,00${NBSP}point sous la limite` })
})

test('au seuil exactement, la demande est du côté du refus', () => {
  assert.deepEqual(marginToThreshold(0.38, 0.38), { below: false, text: 'exactement à la limite' })
})

test('un écart minuscule ne s’écrit jamais « 0 point »', () => {
  assert.equal(marginToThreshold(0.3096, 0.31).text, `0,04${NBSP}point sous la limite`)
  assert.equal(marginToThreshold(0.31001, 0.31).text, `0,001${NBSP}point au-dessus de la limite`)
  // Trop petit pour quatre décimales : ni « 0,00 point », ni « exactement à la limite ».
  assert.deepEqual(marginToThreshold(0.3099999, 0.31), { below: true, text: `moins de 0,0001${NBSP}point sous la limite` })
  assert.equal(marginToThreshold(0.3100001, 0.31).text, `moins de 0,0001${NBSP}point au-dessus de la limite`)
})

test('la course ralentit en approchant de l’arrivée et reste entre 0 et 1', () => {
  assert.equal(easeOut(0), 0)
  assert.equal(easeOut(1), 1)
  assert.equal(easeOut(-3), 0)
  assert.equal(easeOut(7), 1)
  assert.ok(easeOut(0.5) > 0.9)
  assert.ok(easeOut(0.2) < easeOut(0.4))
})
