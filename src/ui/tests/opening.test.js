// Étapes « Comment ça marche » de l'accueil (src/ui/src/opening.js).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openingSteps } from '../src/opening.js'

// Les textes mettent des espaces insécables : ils sont comparés avec des espaces simples.
const plain = (text) => text.replace(/\s/g, ' ')

const fields = (required, optional) => [
  ...Array.from({ length: required }, (_, index) => ({ name: `obligatoire_${index}`, required: true })),
  ...Array.from({ length: optional }, (_, index) => ({ name: `facultatif_${index}`, required: false })),
]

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
