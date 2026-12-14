// Cartes des dossiers d'exemple de l'accueil : les premiers nombres obligatoires du contrat
// (GET /schema), lus dans chaque exemple. Aucun champ n'est écrit à la main : un autre contrat
// donne d'autres lignes.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { formatFieldValue } from './format.js'
import { shortLabel } from './labels.js'
import { layoutFields } from './schema.js'

/** Nombres obligatoires du contrat montrés sur chaque carte. */
export const EXAMPLE_FACTS = 4

// formatNumber (validation.js) sépare les milliers par une espace fine, qui disparaît presque
// entre des chiffres en gras : sur les cartes, une espace insécable normale la remplace, et
// « 95 000 » ne se lit pas « 95000 ».
const NARROW_SPACE = /\u202f/g
const NBSP = '\u00a0'

/**
 * Lignes d'une carte : nom court du champ, nom complet du contrat (au survol), valeur écrite avec
 * son unité. Une valeur qui manque à l'exemple, ou qui n'est pas un nombre fini, n'a pas de
 * ligne : rien n'est inventé.
 * @param {object} example  un exemple de GET /schema
 * @param {import('./schema.js').Field[]} fields
 * @returns {{name: string, label: string, title: string, value: string}[]}
 */
export function exampleFacts(example, fields) {
  return layoutFields(fields)
    .numbers.slice(0, EXAMPLE_FACTS)
    .filter((field) => Number.isFinite(example?.[field.name]))
    .map((field) => ({
      name: field.name,
      label: shortLabel(field),
      title: field.label,
      value: formatFieldValue(field, example[field.name]).replace(NARROW_SPACE, NBSP),
    }))
}
