// Contenu de l'accueil tiré du contrat (GET /schema) et du modèle en service (GET /health) : les
// trois temps d'une demande (« Comment ça marche ») et le tableau des dossiers d'exemple. Aucun
// nombre ni aucun champ n'y est écrit à la main : un autre contrat donne un autre accueil.
import { formatFieldValue, formatPercent, unitFor } from './format.js'
import { shortLabel } from './labels.js'
import { exampleLabel, layoutFields } from './schema.js'
import { formatNumber } from './validation.js'

// Nombres obligatoires du contrat montrés en colonnes dans le tableau des dossiers d'exemple.
const EXAMPLE_COLUMNS = 4

/**
 * Les trois temps d'une demande, montrés avant les dossiers d'exemple.
 * @param {import('./schema.js').Field[]} fields
 * @param {{decision_threshold?: number}|null} [model]  modèle en service, s'il est connu
 * @returns {{title: string, text: string}[]}
 */
export function openingSteps(fields, model) {
  const required = fields.filter((field) => field.required).length
  return [
    {
      title: 'Ouvrir un dossier',
      text: `Partez d’un exemple ou d’un dossier vierge. ${fieldCounts(required, fields.length - required)}`,
    },
    {
      title: 'Estimer le risque',
      text: `Neuraxion calcule le risque que le prêt ne soit pas remboursé et le compare au ${threshold(model)}.`,
    },
    {
      title: 'Donner son avis',
      text: 'Dites si vous êtes d’accord avec l’évaluation, puis retrouvez la demande dans le Suivi.',
    },
  ]
}

/**
 * Tableau des dossiers d'exemple : une ligne par exemple de GET /schema, dans l'ordre reçu. En
 * colonnes, les premiers nombres obligatoires du contrat, avec un nom court, leur unité au pluriel
 * et leur nom complet ; sous le nom de chaque dossier, ses valeurs permises obligatoires (logement,
 * objet du prêt). Une valeur absente de l'exemple reste vide (null).
 * @param {Object<string, object>} examples  exemples de GET /schema, par profil
 * @param {import('./schema.js').Field[]} fields
 */
export function exampleTable(examples, fields) {
  const { numbers, choices } = layoutFields(fields)
  const shown = numbers.slice(0, EXAMPLE_COLUMNS)
  return {
    columns: shown.map((field) => ({
      name: field.name,
      label: field.label,
      short: shortLabel(field),
      // Au pluriel : une colonne porte plusieurs valeurs.
      unit: unitFor(field.unit, 2),
    })),
    rows: Object.entries(examples).map(([profile, example], index) => ({
      profile,
      number: String(index + 1).padStart(2, '0'),
      name: exampleLabel(profile),
      details: choices
        .filter((field) => example?.[field.name] !== undefined && example?.[field.name] !== null)
        .map((field) => formatFieldValue(field, example[field.name]))
        .join(' · '),
      values: shown.map((field) => (typeof example?.[field.name] === 'number' ? formatNumber(example[field.name]) : null)),
    })),
  }
}

// « 7 informations sont obligatoires, les 8 autres facultatives. »
function fieldCounts(required, optional) {
  const mandatory =
    required === 1 ? '1 information est obligatoire' : `${required} informations sont obligatoires`
  if (optional === 0) return `${mandatory}.`
  return `${mandatory}, ${optional === 1 ? 'l’autre est facultative' : `les ${optional} autres facultatives`}.`
}

// Sans modèle connu, le texte ne donne pas de chiffre.
function threshold(model) {
  const value = model?.decision_threshold
  return typeof value === 'number' ? `seuil de ${formatPercent(value)}` : 'seuil du modèle en service'
}
