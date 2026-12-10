// Ligne d'une inférence dans la base (table inferences, docs/api.md) : l'identifiant renvoyé par
// POST /predict et la requête SQL qui montre la ligne dans psql.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

// Même forme que l'UUID que l'API génère : huit, quatre, quatre, quatre et douze chiffres hexadécimaux.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Vrai si le texte a la forme d'un identifiant d'inférence. */
export function isInferenceId(text) {
  return typeof text === 'string' && UUID.test(text)
}

/**
 * Requête à coller dans psql pour voir la ligne de l'inférence. null si l'identifiant n'a pas la
 * forme d'un UUID : rien d'autre n'est jamais recopié dans la requête.
 */
export function inferenceQuery(inferenceId) {
  if (!isInferenceId(inferenceId)) return null
  return `SELECT id, created_at, prediction, decision, model_version FROM inferences WHERE id = '${inferenceId}';`
}
