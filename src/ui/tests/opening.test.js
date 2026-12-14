// Cartes des dossiers d'exemple de l'accueil (src/ui/src/opening.js) et noms courts des champs
// (src/ui/src/labels.js).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { shortLabel } from '../src/labels.js'
import { EXAMPLE_FACTS, exampleFacts } from '../src/opening.js'
import { parseFields } from '../src/schema.js'

const schema = JSON.parse(readFileSync(new URL('../src/mock/schema.json', import.meta.url), 'utf8'))
const fields = parseFields(schema.request_schema)
const NBSP = '\u00a0'

test('une carte montre les quatre premiers nombres obligatoires du contrat, avec leur nom court', () => {
  assert.equal(EXAMPLE_FACTS, 4)
  assert.deepEqual(exampleFacts(schema.examples.moyen, fields), [
    { name: 'loan_amnt', label: 'Montant', title: 'Montant demandé', value: `12${NBSP}000${NBSP}dollars` },
    {
      name: 'annual_inc',
      label: 'Revenu annuel',
      title: 'Revenu annuel déclaré',
      value: `60${NBSP}000${NBSP}dollars par an`,
    },
    {
      name: 'dti',
      label: 'Endettement',
      title: 'Endettement hors prêt immobilier et prêt demandé',
      value: `18,5${NBSP}%`,
    },
    {
      name: 'fico_range_low',
      label: 'Score FICO',
      title: 'Score FICO (borne basse de la tranche)',
      value: `700${NBSP}points`,
    },
  ])
})

test('les milliers sont séparés par une espace insécable normale, jamais par une espace fine', () => {
  for (const example of Object.values(schema.examples)) {
    for (const fact of exampleFacts(example, fields)) assert.doesNotMatch(fact.value, /\u202f/)
  }
  const big = { ...schema.examples.risque, annual_inc: 1250000 }
  assert.equal(exampleFacts(big, fields)[1].value, `1${NBSP}250${NBSP}000${NBSP}dollars par an`)
})

test('une valeur absente ou qui n’est pas un nombre fini n’a pas de ligne, les autres restent', () => {
  const values = (example) => exampleFacts(example, fields).map((fact) => fact.name)
  const { dti, ...withoutDti } = schema.examples.risque
  assert.equal(typeof dti, 'number')
  assert.deepEqual(values(withoutDti), ['loan_amnt', 'annual_inc', 'fico_range_low'])
  for (const wrong of [null, '31,4', Number.NaN, Number.POSITIVE_INFINITY, [31.4]]) {
    assert.deepEqual(values({ ...schema.examples.risque, dti: wrong }), ['loan_amnt', 'annual_inc', 'fico_range_low'])
  }
  assert.deepEqual(values({}), [])
  assert.deepEqual(values(undefined), [])
})

test('les lignes suivent le contrat : un autre ordre ou moins de nombres donnent d’autres lignes', () => {
  const required = fields.filter((field) => field.required && field.kind !== 'select')
  assert.ok(required.length > EXAMPLE_FACTS)
  const reordered = [required[4], ...fields.filter((field) => field !== required[4])]
  assert.deepEqual(
    exampleFacts(schema.examples.moyen, reordered).map((fact) => fact.name),
    [required[4].name, 'loan_amnt', 'annual_inc', 'dti'],
  )
  const two = fields.filter((field) => field.kind === 'select' || !required.slice(2).includes(field))
  assert.deepEqual(
    exampleFacts(schema.examples.moyen, two).map((fact) => fact.name),
    ['loan_amnt', 'annual_inc'],
  )
  // Un nombre facultatif ne prend jamais une ligne, même placé en tête.
  const optional = fields.find((field) => !field.required && field.kind !== 'select')
  const optionalFirst = [optional, ...fields.filter((field) => field !== optional)]
  assert.ok(!exampleFacts(schema.examples.moyen, optionalFirst).some((fact) => fact.name === optional.name))
})

test('un champ sans nom court garde le nom complet du contrat', () => {
  const revolBal = fields.find((field) => field.name === 'revol_bal')
  assert.equal(shortLabel(revolBal), revolBal.label)
  assert.equal(shortLabel({ name: 'toString', label: 'Nom du contrat' }), 'Nom du contrat')
  assert.equal(shortLabel(fields.find((field) => field.name === 'dti')), 'Endettement')
})
