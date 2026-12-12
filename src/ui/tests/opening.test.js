// Contenu de l'accueil (src/ui/src/opening.js) : étapes « Comment ça marche » et tableau des
// dossiers d'exemple.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { exampleTable, openingSteps } from '../src/opening.js'
import { parseFields } from '../src/schema.js'

// Les textes mettent des espaces insécables : ils sont comparés avec des espaces simples.
const plain = (text) => text.replace(/\s/g, ' ')

const fields = (required, optional) => [
  ...Array.from({ length: required }, (_, index) => ({ name: `obligatoire_${index}`, required: true })),
  ...Array.from({ length: optional }, (_, index) => ({ name: `facultatif_${index}`, required: false })),
]

const schema = JSON.parse(readFileSync(new URL('../src/mock/schema.json', import.meta.url), 'utf8'))
const contractFields = parseFields(schema.request_schema)

test('trois étapes, dans l’ordre d’une demande', () => {
  assert.deepEqual(
    openingSteps(fields(7, 8), { decision_threshold: 0.38 }).map((step) => step.title),
    ['Ouvrir un dossier', 'Estimer le risque', 'Donner son avis'],
  )
})

test('les nombres d’informations viennent du contrat', () => {
  const [open] = openingSteps(fields(7, 8), null)
  assert.equal(
    plain(open.text),
    'Partez d’un exemple ou d’un dossier vierge. 7 informations sont obligatoires, les 8 autres facultatives.',
  )
})

test('le texte s’accorde avec une seule information, et sans information facultative', () => {
  assert.equal(
    plain(openingSteps(fields(1, 1), null)[0].text),
    'Partez d’un exemple ou d’un dossier vierge. 1 information est obligatoire, l’autre est facultative.',
  )
  assert.equal(
    plain(openingSteps(fields(4, 0), null)[0].text),
    'Partez d’un exemple ou d’un dossier vierge. 4 informations sont obligatoires.',
  )
})

test('le seuil est celui du modèle en service, et aucun chiffre n’est donné quand il est inconnu', () => {
  assert.equal(
    plain(openingSteps(fields(7, 8), { decision_threshold: 0.38 })[1].text),
    'Neuraxion calcule le risque que le prêt ne soit pas remboursé et le compare au seuil de 38 %.',
  )
  assert.equal(
    plain(openingSteps(fields(7, 8), null)[1].text),
    'Neuraxion calcule le risque que le prêt ne soit pas remboursé et le compare au seuil du modèle en service.',
  )
})

test('tableau des exemples : les quatre premiers nombres obligatoires, en nom court avec leur unité', () => {
  const { columns } = exampleTable(schema.examples, contractFields)
  assert.deepEqual(
    columns.map((column) => column.name),
    ['loan_amnt', 'annual_inc', 'dti', 'fico_range_low'],
  )
  assert.deepEqual(
    columns.map((column) => column.short),
    ['Montant', 'Revenu annuel', 'Endettement', 'Score FICO'],
  )
  assert.deepEqual(
    columns.map((column) => column.unit),
    ['dollars', 'dollars par an', '%', 'points'],
  )
  assert.equal(columns[2].label, 'Endettement hors prêt immobilier et prêt demandé')
})

test('une ligne par exemple : son numéro, son nom, ses valeurs permises dessous et ses nombres sans unité', () => {
  const { rows } = exampleTable(schema.examples, contractFields)
  assert.deepEqual(
    rows.map((row) => [row.profile, row.number, row.name]),
    [
      ['prudent', '01', 'Prudent'],
      ['moyen', '02', 'Moyen'],
      ['risque', '03', 'Risqué'],
    ],
  )
  assert.equal(rows[0].details, 'Propriétaire avec crédit · Carte de crédit')
  assert.deepEqual(rows[0].values.map(plain), ['8 000', '95 000', '8,2', '780'])
})

test('une valeur absente de l’exemple reste vide, sans rien inventer', () => {
  const { rows } = exampleTable({ partiel: { loan_amnt: 5000, purpose: 'car' } }, contractFields)
  assert.equal(rows[0].name, 'Partiel')
  assert.equal(rows[0].details, 'Voiture')
  assert.deepEqual(
    rows[0].values.map((value) => (value === null ? null : plain(value))),
    ['5 000', null, null, null],
  )
})
