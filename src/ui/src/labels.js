// Libellés français des valeurs permises, affichés sur les cases à choix et dans le dossier envoyé.
// La case affiche le libellé, mais le formulaire envoie toujours le code de l'API
// (debt_consolidation, RENT). Une valeur que cette table ne connaît pas (contrat modifié)
// s'affiche avec son code, sans rien inventer.
// Aussi : les noms courts de quelques champs, pour les en-têtes du tableau des dossiers d'exemple.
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

function own(object, key) {
  return Object.hasOwn(object, key) ? object[key] : undefined
}

/** Libellé d'une valeur permise : « Regroupement de dettes », ou le code s'il est inconnu. */
export function valueLabel(fieldName, value) {
  const labels = own(VALUE_LABELS, fieldName)
  const label = labels && own(labels, String(value))
  return label ?? String(value)
}

// Noms courts des champs montrés en colonnes sur l'accueil. Le nom complet reste celui du contrat
// (title de GET /schema) : un champ que cette table ne connaît pas garde son nom complet.
const SHORT_LABELS = {
  loan_amnt: 'Montant',
  annual_inc: 'Revenu annuel',
  dti: 'Endettement',
  fico_range_low: 'Score FICO',
}

/** Nom court d'un champ : « Endettement », ou son nom complet s'il n'en a pas. */
export function shortLabel(field) {
  return own(SHORT_LABELS, field.name) ?? field.label
}
