// Géométrie de la jauge (src/ui/src/gauge.js), comparée aux dessins du kit de design.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gaugeArc, gaugeGeometry, gaugePoint } from '../src/gauge.js'

test('0 à gauche, 0,5 en haut, 1 à droite, sur le rayon 118 centré en (160, 160)', () => {
  assert.deepEqual(gaugePoint(0), { x: 42, y: 160 })
  assert.deepEqual(gaugePoint(0.5), { x: 160, y: 42 })
  assert.deepEqual(gaugePoint(1), { x: 278, y: 160 })
})

test('jauge-exemple-18-9.svg : probabilité 18,9 %, seuil 31 %', () => {
  const g = gaugeGeometry(0.189, 0.31)
  assert.equal(g.approveArc, 'M42 160A118 118 0 0 1 93.7 62.4')
  assert.equal(g.rejectArc, 'M93.7 62.4A118 118 0 0 1 278 160')
  assert.deepEqual(g.tick, { from: { x: 104.9, y: 78.9 }, to: { x: 83.6, y: 47.5 } })
  assert.deepEqual(g.label, { x: 74.6, y: 38.3 })
  assert.deepEqual(g.needle, { x: 83.7, y: 108.5 })
  assert.deepEqual(g.dot, { x: 62.2, y: 94 })
  assert.equal(g.startAngle, -34)
})

test('jauge-exemple-70-8.svg : probabilité 70,8 %, même seuil', () => {
  const g = gaugeGeometry(0.708, 0.31)
  assert.deepEqual(g.needle, { x: 215.9, y: 87 })
  assert.deepEqual(g.dot, { x: 231.7, y: 66.3 })
  assert.equal(g.startAngle, -127.4)
})

test('le seuil peut être n’importe où : 62 % pour la version 4, et aux deux bouts', () => {
  const v4 = gaugeGeometry(0.189, 0.62)
  assert.equal(v4.approveArc, gaugeArc(0, 0.62))
  assert.ok(v4.tick.from.x > 160, 'un seuil au-delà de 50 % est à droite du centre')
  for (const threshold of [0, 1]) {
    const g = gaugeGeometry(0.5, threshold)
    assert.ok(g.label.x >= 22 && g.label.x <= 298, `libellé dans la boîte pour un seuil de ${threshold}`)
  }
})

test('une valeur hors de [0, 1] reste sur la jauge', () => {
  assert.deepEqual(gaugePoint(-0.2), gaugePoint(0))
  assert.deepEqual(gaugePoint(1.4), gaugePoint(1))
  assert.equal(gaugeGeometry(1.4, 0.31).startAngle, -180)
})
