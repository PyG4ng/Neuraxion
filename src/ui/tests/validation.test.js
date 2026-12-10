// Contrôle des valeurs avant l'envoi (src/ui/src/validation.js).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseFields } from '../src/schema.js'
import {
  checkField,
  describeField,
  emptyValues,
  formatNumber,
  parseNumber,
  validateForm,
  valuesFromExample,
} from '../src/validation.js'

const illustrationSchema = JSON.parse(readFileSync(new URL('./fixtures/schema-illustration.json', import.meta.url), 'utf8'))
const fields = parseFields(illustrationSchema.request_schema)
const field = (name) => fields.find((candidate) => candidate.name === name)

test('les nombres se saisissent à la française ou à l’anglaise', () => {
  assert.equal(parseNumber('12000'), 12000)
  assert.equal(parseNumber('12 000'), 12000)
  assert.equal(parseNumber('12\u202f000'), 12000)
  assert.equal(parseNumber('18,4'), 18.4)
  assert.equal(parseNumber('18.4'), 18.4)
  assert.equal(parseNumber('-3'), -3)
  for (const text of ['', 'abc', '1,2,3', '12e3', '1.000.000', '--1']) {
    assert.ok(Number.isNaN(parseNumber(text)), `« ${text} » ne doit pas passer pour un nombre`)
  }
})

test('une espace n’est acceptée qu’entre des groupes de trois chiffres : « 12 34 » est refusé, pas lu 1234', () => {
  for (const text of ['1 234 567', '1\u00a0234', '1\u202f234', ' 12 000 ']) {
    assert.ok(!Number.isNaN(parseNumber(text)), `« ${text} » est un nombre bien écrit`)
  }
  for (const text of ['12 34', '1 2345', '1  234', '12 000 0', '1 234,5 6']) {
    assert.ok(Number.isNaN(parseNumber(text)), `« ${text} » ne doit pas être corrigé en silence`)
  }
  assert.deepEqual(checkField(field('annual_inc'), '12 34'), { error: 'doit être un nombre' })
})

test('un entier est contrôlé sur le texte saisi, que la conversion arrondirait sans prévenir', () => {
  const integer = { name: 'open_acc', kind: 'integer', valueType: 'integer', required: true }
  assert.deepEqual(checkField(integer, '3,0'), { value: 3 })
  assert.deepEqual(checkField(integer, '3,0000000000000001'), { error: 'doit être un nombre entier' })
  assert.deepEqual(checkField(integer, String(2 ** 53)), { value: 2 ** 53 })
  assert.deepEqual(checkField(integer, '9007199254740993'), {
    error: `doit être inférieur ou égal à ${formatNumber(2 ** 53)}`,
  })
  assert.deepEqual(checkField(integer, '-9007199254740993'), {
    error: `doit être supérieur ou égal à ${formatNumber(-(2 ** 53))}`,
  })
})

test('une valeur hors bornes est signalée avant l’envoi, avec le message de l’API', () => {
  assert.deepEqual(checkField(field('loan_amnt'), '500'), {
    error: `doit être supérieur ou égal à ${formatNumber(1000)}`,
  })
  assert.deepEqual(checkField(field('loan_amnt'), '50000'), {
    error: `doit être inférieur ou égal à ${formatNumber(40000)}`,
  })
  assert.deepEqual(checkField(field('dti'), '101'), { error: 'doit être inférieur ou égal à 100' })
  assert.deepEqual(checkField(field('annual_inc'), '-1'), { error: 'doit être supérieur ou égal à 0' })
})

test('les bornes elles-mêmes sont acceptées', () => {
  assert.deepEqual(checkField(field('loan_amnt'), '1000'), { value: 1000 })
  assert.deepEqual(checkField(field('loan_amnt'), '40 000'), { value: 40000 })
})

test('un texte qui n’est pas un nombre est refusé', () => {
  assert.deepEqual(checkField(field('annual_inc'), 'beaucoup'), { error: 'doit être un nombre' })
})

test('un champ obligatoire vide est signalé, un champ facultatif vide est simplement omis', () => {
  assert.deepEqual(checkField(field('loan_amnt'), ''), { error: 'champ obligatoire manquant' })
  assert.deepEqual(checkField(field('home_ownership'), ''), { error: 'champ obligatoire manquant' })
  assert.deepEqual(checkField(field('dti'), '   '), {})
})

test('un entier refuse les décimales et les valeurs trop grandes pour le modèle', () => {
  const integer = { name: 'open_acc', kind: 'integer', valueType: 'integer', required: true }
  assert.deepEqual(checkField(integer, '3'), { value: 3 })
  assert.deepEqual(checkField(integer, '2,5'), { error: 'doit être un nombre entier' })
  assert.deepEqual(checkField(integer, 'deux'), { error: 'doit être un nombre entier' })
  assert.equal(checkField(integer, '99999999999999999999').error, `doit être inférieur ou égal à ${formatNumber(2 ** 53)}`)
})

test('une liste déroulante renvoie la valeur permise, avec son type', () => {
  assert.deepEqual(checkField(field('home_ownership'), '2'), { value: 'MORTGAGE' })
  const term = { name: 'term', kind: 'select', valueType: 'integer', required: true, options: [36, 60] }
  assert.deepEqual(checkField(term, '1'), { value: 60 })
  assert.match(checkField(term, '7').error, /^valeur non permise, valeurs possibles : 36, 60$/)
})

test('un texte libre refuse le caractère NUL, que PostgreSQL ne sait pas stocker', () => {
  const free = { name: 'note', kind: 'text', valueType: 'string', required: true }
  assert.deepEqual(checkField(free, 'abc'), { value: 'abc' })
  assert.deepEqual(checkField(free, 'a\u0000b'), { error: 'doit être une chaîne de caractères valide' })
})

test('le formulaire envoie des nombres JSON, jamais du texte', () => {
  const values = { loan_amnt: '12 000', annual_inc: '55000', dti: '18,4', home_ownership: '0' }
  const { payload, errors } = validateForm(fields, values)
  assert.deepEqual(errors, {})
  assert.deepEqual(payload, { loan_amnt: 12000, annual_inc: 55000, dti: 18.4, home_ownership: 'RENT' })
  assert.equal(JSON.stringify(payload), '{"loan_amnt":12000,"annual_inc":55000,"dti":18.4,"home_ownership":"RENT"}')
})

test('un formulaire vide n’est pas envoyé et chaque champ obligatoire est signalé', () => {
  const { payload, errors } = validateForm(fields, emptyValues(fields))
  assert.equal(payload, null)
  assert.deepEqual(Object.keys(errors), ['loan_amnt', 'annual_inc', 'home_ownership'])
})

test('chaque exemple de GET /schema remplit le formulaire et repart à l’identique', () => {
  for (const [profile, example] of Object.entries(illustrationSchema.examples)) {
    const { payload, errors } = validateForm(fields, valuesFromExample(fields, example))
    assert.deepEqual(errors, {}, `exemple ${profile}`)
    assert.deepEqual(payload, example, `exemple ${profile}`)
  }
})

test('un exemple sans champ facultatif laisse ce champ vide', () => {
  const values = valuesFromExample(fields, illustrationSchema.examples.risque)
  assert.equal(values.dti, '')
  assert.equal(values.home_ownership, '0')
  assert.equal(values.loan_amnt, '30\u202f000')
})

test('l’aide sous chaque champ donne les bornes et l’unité', () => {
  assert.equal(describeField(field('loan_amnt')), `Entre ${formatNumber(1000)} et ${formatNumber(40000)} · dollars`)
  assert.equal(describeField(field('annual_inc')), 'Au moins 0 · dollars par an')
  assert.equal(describeField(field('home_ownership')), '')
})

test('un exemple remplit les nombres groupés par milliers, sans arrondi, et repart à l’identique', () => {
  const amount = { ...field('loan_amnt'), min: undefined, max: undefined }
  const cases = [
    [12000, '12 000'],
    [1234567.891234, '1 234 567,891234'],
    [999, '999'],
    [-45000.5, '-45 000,5'],
    [0.000123, '0,000123'],
  ]
  for (const [value, text] of cases) {
    const values = valuesFromExample([amount], { loan_amnt: value })
    assert.equal(values.loan_amnt, text, String(value))
    assert.equal(checkField(amount, values.loan_amnt).value, value, text)
  }
})
