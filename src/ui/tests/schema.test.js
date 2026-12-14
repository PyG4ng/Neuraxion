// Lecture du JSON Schema publié par GET /schema (src/ui/src/schema.js).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { exampleLabel, keepNumbersWithWords, layoutFields, parseFields } from '../src/schema.js'

const illustrationSchema = JSON.parse(
  readFileSync(new URL('./fixtures/schema-illustration.json', import.meta.url), 'utf8'),
)

test('le schéma du contrat C4 donne quatre champs, dans l’ordre du contrat', () => {
  const fields = parseFields(illustrationSchema.request_schema)
  assert.deepEqual(
    fields.map((field) => field.name),
    ['loan_amnt', 'annual_inc', 'dti', 'home_ownership'],
  )
})

test('un nombre obligatoire garde ses bornes, son libellé et son unité', () => {
  const [loanAmount] = parseFields(illustrationSchema.request_schema)
  assert.deepEqual(loanAmount, {
    name: 'loan_amnt',
    label: 'Montant demandé',
    kind: 'number',
    valueType: 'number',
    required: true,
    min: 1000,
    max: 40000,
    options: undefined,
    unit: 'dollars',
  })
})

test('un champ facultatif (anyOf avec null) est lu dans sa branche non nulle', () => {
  const dti = parseFields(illustrationSchema.request_schema).find((field) => field.name === 'dti')
  assert.equal(dti.required, false)
  assert.equal(dti.kind, 'number')
  assert.equal(dti.min, 0)
  assert.equal(dti.max, 100)
  assert.equal(dti.label, "Taux d'endettement")
  assert.equal(dti.unit, 'pourcentage')
})

test('des valeurs permises donnent une liste déroulante', () => {
  const home = parseFields(illustrationSchema.request_schema).find((field) => field.name === 'home_ownership')
  assert.equal(home.kind, 'select')
  assert.equal(home.valueType, 'string')
  assert.deepEqual(home.options, ['RENT', 'OWN', 'MORTGAGE'])
})

test('toutes les formes de build_request_model() sont reconnues', () => {
  const fields = parseFields({
    properties: {
      open_acc: { type: 'integer', minimum: 0, maximum: 90, title: 'Comptes ouverts' },
      emp_title_free: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Texte libre' },
      term: { type: 'integer', enum: [36, 60], title: 'Durée' },
      purpose: {
        anyOf: [{ type: 'string', enum: ['car', 'house'] }, { type: 'null' }],
        default: null,
        title: 'Objet du prêt',
      },
      single: { const: 'ONLY', type: 'string' },
      untitled: { type: 'number' },
    },
    required: ['open_acc', 'term', 'single', 'untitled'],
  })
  const byName = Object.fromEntries(fields.map((field) => [field.name, field]))
  assert.equal(byName.open_acc.kind, 'integer')
  assert.equal(byName.open_acc.max, 90)
  assert.equal(byName.emp_title_free.kind, 'text')
  assert.equal(byName.emp_title_free.required, false)
  assert.equal(byName.term.kind, 'select')
  assert.equal(byName.term.valueType, 'integer')
  assert.deepEqual(byName.purpose.options, ['car', 'house'])
  assert.equal(byName.purpose.required, false)
  assert.deepEqual(byName.single.options, ['ONLY'])
  assert.equal(byName.untitled.label, 'untitled')
})

test('un schéma sans champ est refusé avec un message clair', () => {
  assert.throws(() => parseFields({}), /ne décrit aucun champ/)
  assert.throws(() => parseFields(undefined), /ne décrit aucun champ/)
})

test('les profils d’exemple ont un libellé lisible', () => {
  assert.equal(exampleLabel('risque'), 'Risqué')
  assert.equal(exampleLabel('prudent'), 'Prudent')
  assert.equal(exampleLabel('tres_risque'), 'Tres risque')
})

test('écran du dossier : nombres obligatoires, puis tuiles obligatoires, puis facultatifs', () => {
  const v1 = JSON.parse(readFileSync(new URL('../src/mock/schema.json', import.meta.url), 'utf8'))
  const { numbers, choices, optional, order } = layoutFields(parseFields(v1.request_schema))
  const names = (fields) => fields.map((field) => field.name)
  assert.deepEqual(names(numbers), ['loan_amnt', 'annual_inc', 'dti', 'fico_range_low', 'revol_bal'])
  assert.deepEqual(names(choices), ['home_ownership', 'purpose'])
  assert.equal(optional.length, 8)
  assert.ok(optional.every((field) => !field.required))
  assert.deepEqual(names(order), [...names(numbers), ...names(choices), ...names(optional)])
})

test('écran du dossier : une liste facultative reste avec les facultatifs', () => {
  const fields = parseFields({
    properties: {
      a: { type: 'number' },
      b: { anyOf: [{ type: 'string', enum: ['x', 'y'] }, { type: 'null' }], default: null },
      c: { type: 'string', enum: ['x'] },
    },
    required: ['a', 'c'],
  })
  const { numbers, choices, optional } = layoutFields(fields)
  assert.deepEqual(
    [numbers, choices, optional].map((group) => group.map((field) => field.name)),
    [['a'], ['c'], ['b']],
  )
})

test('libellés : un nombre reste collé au mot qui le suit, le reste du texte ne change pas', () => {
  assert.equal(
    keepNumbersWithWords('Part des cartes utilisées à plus de 75 %'),
    'Part des cartes utilisées à plus de 75\u00a0%',
  )
  assert.equal(keepNumbersWithWords('Demandes sur 6 mois (hors auto)'), 'Demandes sur 6\u00a0mois (hors auto)')
  assert.equal(keepNumbersWithWords('Montant demandé'), 'Montant demandé')
  assert.equal(keepNumbersWithWords('Note 3 '), 'Note 3 ')
  const v1 = JSON.parse(readFileSync(new URL('../src/mock/schema.json', import.meta.url), 'utf8'))
  const labels = parseFields(v1.request_schema).map((field) => field.label)
  assert.ok(labels.includes('Comptes de crédit ouverts sur les 24\u00a0derniers mois'))
})
