// Avis sur une décision (onglet Votre avis) : d'accord ou pas d'accord, avec un commentaire
// facultatif, envoyés ensemble à POST /feedback (docs/api.md).
//
// L'API remplace l'avis et le commentaire à chaque appel : un avis envoyé sans commentaire efface
// le commentaire précédent. L'interface renvoie donc le texte de la zone de commentaire avec chaque
// avis, et la zone reprend le commentaire enregistré quand on revient sur la décision.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

/** Taille maximale du commentaire, comme l'API (FEEDBACK_COMMENT_MAX, src/api/schemas.py). */
export const COMMENT_MAX = 500

export const FEEDBACK_WORDS = { agree: 'd’accord', disagree: 'pas d’accord' }

/**
 * Commentaire tel qu'il part : sans espaces autour, null s'il est vide ou absent.
 * @param {string|null|undefined} text  texte de la zone de commentaire
 */
export function commentToSend(text) {
  if (text === undefined || text === null) return null
  if (typeof text !== 'string') throw new TypeError('Le commentaire doit être un texte.')
  const trimmed = text.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * Corps de POST /feedback. Sans commentaire, le champ comment n'est pas envoyé : l'API enregistre
 * alors null, et efface le commentaire précédent.
 */
export function feedbackBody(inferenceId, feedback, comment) {
  const text = commentToSend(comment)
  return text === null ? { inference_id: inferenceId, feedback } : { inference_id: inferenceId, feedback, comment: text }
}

/**
 * Vrai si la zone ne contient plus le commentaire enregistré : il faut le renvoyer pour le garder.
 * @param {string} text  texte de la zone
 * @param {{feedback: string, comment: string|null}|undefined} saved  avis enregistré
 */
export function commentChanged(text, saved) {
  return commentToSend(text) !== (saved?.comment ?? null)
}

/** Ligne d'état sous les boutons, une fois l'avis enregistré. */
export function feedbackStatus(saved) {
  if (!saved) return null
  const comment = saved.comment ? ', avec votre commentaire' : ''
  return `Avis enregistré : ${FEEDBACK_WORDS[saved.feedback]}${comment}. Vous pouvez en changer à tout moment.`
}

/** Message de l'API sur le champ comment (422), ou null. */
export function commentError(error) {
  const found = Array.isArray(error?.errors) ? error.errors.find((item) => item?.field === 'comment') : undefined
  return typeof found?.message === 'string' ? found.message : null
}
