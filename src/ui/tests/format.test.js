// Mise en forme des valeurs affichées (src/ui/src/format.js) et libellés des valeurs permises
// (src/ui/src/labels.js).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  formatDayTime,
  formatDollars,
  formatElapsed,
  formatFieldValue,
  formatMetric,
  formatPercent,
  formatTime,
  plural,
  readDate,
  unitFor,
} from '../src/format.js'
import { shortLabel, valueLabel } from '../src/labels.js'
import { parseFields } from '../src/schema.js'

const schema = JSON.parse(readFileSync(new URL('../src/mock/schema.json', import.meta.url), 'utf8'))
const fields = parseFields(schema.request_schema)
const field = (name) => fields.find((candidate) => candidate.name === name)
const NBSP = ' '
const THIN = ' '

test('montants des cartes de profil : « 8 000 $ », sans coupure avant le symbole', () => {
  assert.equal(formatDollars(8000), `8${THIN}000${NBSP}$`)
  assert.equal(formatDollars(95000), `95${THIN}000${NBSP}$`)
})

test('ROC-AUC et seuil de promotion : quatre décimales, jamais en pourcentage', () => {
  assert.equal(formatMetric(0.669), '0,6690')
  assert.equal(formatMetric(0.6502), '0,6502')
  assert.equal(formatMetric(0.58704), '0,5870')
})

test('dates de l’API : microsecondes de Python acceptées, date absente ou illisible refusée', () => {
  assert.equal(readDate('2026-12-10T09:17:08.120000Z').toISOString(), '2026-12-10T09:17:08.120Z')
  assert.equal(readDate('2026-12-10T10:17:08+01:00').toISOString(), '2026-12-10T09:17:08.000Z')
  for (const bad of [undefined, null, '', 'hier', 42, {}]) assert.equal(readDate(bad), null, String(bad))
  assert.equal(readDate(new Date('invalide')), null)
})

test('heures affichées : « 10:17:08 » et « 10 déc. 2026 à 10:17:08 », dans le fuseau demandé', () => {
  const date = new Date('2026-12-10T09:17:08Z')
  assert.equal(formatTime(date, 'Europe/Paris'), '10:17:08')
  assert.equal(formatDayTime(date, 'Europe/Paris'), '10 déc. 2026 à 10:17:08')
  assert.equal(formatTime(date, 'UTC'), '09:17:08')
})

test('temps écoulé de l’entraînement : minutes et secondes, sans valeur négative', () => {
  assert.equal(formatElapsed(0), '00:00')
  assert.equal(formatElapsed(27_900), '00:27')
  assert.equal(formatElapsed(61_000), '01:01')
  assert.equal(formatElapsed(3_725_000), '62:05')
  assert.equal(formatElapsed(-5000), '00:00')
})

test('unités accordées : % pour un pourcentage, singulier sous 2, « mois » invariable', () => {
  assert.equal(unitFor('pourcentage', 50), '%')
  assert.equal(unitFor('demandes', 1), 'demande')
  assert.equal(unitFor('demandes', 0), 'demande')
  assert.equal(unitFor('demandes', 4), 'demandes')
  assert.equal(unitFor('dollars par an', 1.5), 'dollar par an')
  assert.equal(unitFor('mois', 1), 'mois')
  assert.equal(unitFor(undefined, 3), '')
})

test('onglet Le dossier : les valeurs du profil Moyen telles que les montre le kit de design', () => {
  const moyen = schema.examples.moyen
  const shown = Object.fromEntries(fields.map((item) => [item.name, formatFieldValue(item, moyen[item.name])]))
  assert.equal(shown.loan_amnt, `12${THIN}000${NBSP}dollars`)
  assert.equal(shown.annual_inc, `60${THIN}000${NBSP}dollars par an`)
  assert.equal(shown.dti, `18,5${NBSP}%`)
  assert.equal(shown.home_ownership, 'Locataire')
  assert.equal(shown.purpose, 'Regroupement de dettes')
  assert.equal(shown.fico_range_low, `700${NBSP}points`)
  assert.equal(shown.inq_last_6mths, `1${NBSP}demande`)
  assert.equal(shown.mort_acc, `1${NBSP}compte`)
  assert.equal(shown.acc_open_past_24mths, `4${NBSP}comptes`)
  assert.equal(shown.mo_sin_old_rev_tl_op, `150${NBSP}mois`)
})

test('onglet Le dossier : un champ facultatif laissé vide s’affiche « Non renseigné »', () => {
  assert.equal(formatFieldValue(field('mort_acc'), undefined), 'Non renseigné')
  assert.equal(formatFieldValue(field('mort_acc'), null), 'Non renseigné')
  assert.equal(formatFieldValue(field('mort_acc'), 0), `0${NBSP}compte`)
})

test('« 1 champ », « 7 champs »', () => {
  assert.equal(plural(1, 'champ'), '1 champ')
  assert.equal(plural(7, 'champ'), '7 champs')
  assert.equal(plural(0, 'facultatif'), '0 facultatifs')
})

test('chaque valeur permise du contrat v1 a son libellé français', () => {
  for (const name of ['purpose', 'home_ownership']) {
    for (const option of field(name).options) {
      assert.notEqual(valueLabel(name, option), option, `${name} ${option}`)
    }
  }
  assert.equal(valueLabel('purpose', 'debt_consolidation'), 'Regroupement de dettes')
  assert.equal(valueLabel('home_ownership', 'RENT'), 'Locataire')
})

test('une valeur ou une variable inconnue garde son code', () => {
  assert.equal(valueLabel('purpose', 'crypto'), 'crypto')
  assert.equal(valueLabel('grade', 'A'), 'A')
  assert.equal(valueLabel('purpose', 'toString'), 'toString')
  assert.equal(valueLabel('constructor', 'name'), 'name')
  assert.equal(valueLabel('purpose', '__proto__'), '__proto__')
})

test('nom court d’un champ pour un en-tête de tableau, ou son nom complet s’il n’en a pas', () => {
  assert.equal(shortLabel({ name: 'dti', label: 'Endettement hors prêt immobilier et prêt demandé' }), 'Endettement')
  assert.equal(shortLabel({ name: 'fico_range_low', label: 'Score FICO (borne basse de la tranche)' }), 'Score FICO')
  assert.equal(
    shortLabel({ name: 'revol_bal', label: 'Encours des crédits renouvelables' }),
    'Encours des crédits renouvelables',
  )
  assert.equal(shortLabel({ name: 'toString', label: 'Libellé du contrat' }), 'Libellé du contrat')
})

test('pourcentages : sans zéro inutile, avec la même espace insécable partout', () => {
  assert.equal(formatPercent(0.31), '31\u00a0%')
  assert.equal(formatPercent(0.0883), '8,83\u00a0%')
  assert.equal(formatPercent(0.18854, 1), '18,9\u00a0%')
  assert.equal(formatPercent(1), '100\u00a0%')
})

test('pourcentages à décimales imposées : les zéros restent, 18,9 % s’écrit « 18,90 % »', () => {
  assert.equal(formatPercent(0.189, 2, 2), '18,90\u00a0%')
  assert.equal(formatPercent(0.31, 2, 2), '31,00\u00a0%')
  assert.equal(formatPercent(0.18854, 2, 2), '18,85\u00a0%')
  // Jamais plus de décimales imposées que de décimales permises.
  assert.equal(formatPercent(0.189, 1, 2), '18,9\u00a0%')
  // Le format sans zéro imposé n’est pas remplacé par l’autre.
  assert.equal(formatPercent(0.31, 2), '31\u00a0%')
})
