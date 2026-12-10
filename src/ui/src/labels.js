// Libellés français des valeurs permises, affichés sur les tuiles et dans l'onglet Le dossier.
// La tuile affiche le libellé, mais le formulaire envoie toujours le code de l'API
// (debt_consolidation, RENT). Une valeur que cette table ne connaît pas (contrat modifié)
// s'affiche avec son code, sans rien inventer.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

const VALUE_LABELS = {
  purpose: {
    debt_consolidation: 'Regroupement de dettes',
    credit_card: 'Carte de crédit',
    home_improvement: 'Travaux',
    major_purchase: 'Gros achat',
    small_business: 'Petite entreprise',
    car: 'Voiture',
    medical: 'Santé',
    moving: 'Déménagement',
    vacation: 'Vacances',
    house: 'Maison',
    wedding: 'Mariage',
    renewable_energy: 'Énergie renouvelable',
    educational: 'Études',
    other: 'Autre',
  },
  home_ownership: {
    RENT: 'Locataire',
    MORTGAGE: 'Propriétaire avec crédit',
    OWN: 'Propriétaire',
    OTHER: 'Autre',
    NONE: 'Aucun',
    ANY: 'Non précisé',
  },
}

// Préfixe des fichiers d'icônes de tuiles (src/drawings/tiles/objet-car.svg...), par variable.
const TILE_PREFIXES = { purpose: 'objet', home_ownership: 'logement' }

function own(object, key) {
  return Object.hasOwn(object, key) ? object[key] : undefined
}

/** Libellé d'une valeur permise : « Regroupement de dettes », ou le code s'il est inconnu. */
export function valueLabel(fieldName, value) {
  const labels = own(VALUE_LABELS, fieldName)
  const label = labels && own(labels, String(value))
  return label ?? String(value)
}

/**
 * Nom du fichier d'icône d'une tuile (sans dossier ni extension), ou null si le kit n'en a pas
 * dessiné pour cette valeur : la tuile reçoit alors l'icône neutre.
 */
export function tileIconName(fieldName, value) {
  const prefix = own(TILE_PREFIXES, fieldName)
  const labels = own(VALUE_LABELS, fieldName)
  if (!prefix || !labels || own(labels, String(value)) === undefined) return null
  return `${prefix}-${value}`
}
