// Identifiant d'une inférence, renvoyé par POST /predict : celui de sa ligne dans la base (table
// inferences, docs/api.md).
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

// Même forme que l'UUID que l'API génère : huit, quatre, quatre, quatre et douze chiffres hexadécimaux.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Phrase affichée à la place d'un identifiant d'inférence absent ou mal formé. */
export const UNREADABLE_INFERENCE_ID = 'L’API n’a pas renvoyé d’identifiant d’inférence lisible.'

/** Vrai si le texte a la forme d'un identifiant d'inférence. */
export function isInferenceId(text) {
  return typeof text === 'string' && UUID.test(text)
}
