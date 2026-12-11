// POST /feedback du mode simulé : mêmes contrôles et même réponse que l'API (src/api/feedback.py
// et FeedbackRequest dans src/api/schemas.py), pour que la zone de commentaire se comporte en
// mode simulé comme avec le vrai backend.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { COMMENT_MAX } from '../feedback.js'
import { ApiError } from '../http.js'

// Messages de l'API (src/api/feedback.py et src/api/errors.py), repris tels quels.
export const NOT_FOUND_DETAIL =
  "Aucune inférence réussie ne porte cet identifiant. Utilisez l'inference_id renvoyé par une réponse 200 de POST /predict."
const VALIDATION_DETAIL =
  'La demande a été refusée : un champ ne respecte pas le contrat. Les champs attendus sont décrits par GET /schema.'

/**
 * Contrôle du commentaire, dans l'ordre de l'API : un texte ou null, 500 caractères au plus
 * (comptés en points de code, espaces compris), sans caractère NUL.
 * @returns {string|null}  message d'erreur, ou null si le commentaire est accepté
 */
export function commentProblem(comment) {
  if (comment === undefined || comment === null) return null
  if (typeof comment !== 'string') return 'doit être une chaîne de caractères'
  if ([...comment].length > COMMENT_MAX) return `doit contenir au plus ${COMMENT_MAX} caractères`
  if (comment.includes('\u0000')) return 'doit être une chaîne de caractères valide'
  return null
}

/**
 * Réponse simulée de POST /feedback pour un corps déjà construit (feedbackBody, feedback.js).
 * @param {{inference_id: string, feedback: string, comment?: string|null}} body
 * @param {Set<string>} inferences  identifiants des prédictions simulées de la page
 */
export function simulatedFeedback(body, inferences) {
  const problem = commentProblem(body.comment)
  if (problem) {
    throw new ApiError({
      status: 422,
      code: 'VALIDATION_ERROR',
      detail: VALIDATION_DETAIL,
      errors: [{ field: 'comment', message: problem }],
    })
  }
  if (!inferences.has(body.inference_id)) {
    throw new ApiError({ status: 404, code: 'NOT_FOUND', detail: NOT_FOUND_DETAIL })
  }
  const comment = typeof body.comment === 'string' && body.comment.trim() !== '' ? body.comment.trim() : null
  return { inference_id: body.inference_id, feedback: body.feedback, comment }
}
