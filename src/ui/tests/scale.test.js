// La règle du thème Seuil (src/ui/src/scale.js) : places sur la ligne, graduations, fin de course.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { easeOut, scalePosition, scaleTicks } from '../src/scale.js'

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

test('la course ralentit en approchant de l’arrivée et reste entre 0 et 1', () => {
  assert.equal(easeOut(0), 0)
  assert.equal(easeOut(1), 1)
  assert.equal(easeOut(-3), 0)
  assert.equal(easeOut(7), 1)
  assert.ok(easeOut(0.5) > 0.9)
  assert.ok(easeOut(0.2) < easeOut(0.4))
})
