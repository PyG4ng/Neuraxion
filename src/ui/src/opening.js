// Les trois temps d'une demande, montrés sur l'accueil avant les dossiers d'exemple
// (« Comment ça marche »). Les nombres viennent du contrat (GET /schema) et du modèle en service
// (GET /health) : aucun n'est écrit à la main.
import { formatPercent } from './format.js'

/**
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
