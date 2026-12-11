// Onglet Votre avis (A7) : d'accord ou pas d'accord avec la décision, et un commentaire facultatif,
// envoyés ensemble à POST /feedback. Un nouvel avis remplace le précédent, commentaire compris :
// le texte de la zone part donc avec chaque clic, et la zone reprend le commentaire enregistré.
// L'avis ne sert jamais à entraîner le modèle.
import { useId, useState } from 'react'
import { sendFeedback } from '../../api.js'
import { COMMENT_MAX, commentChanged, commentError, feedbackStatus } from '../../feedback.js'
import { isInferenceId } from '../../inference.js'
import { errorMessage } from '../../messages.js'
import { CheckIcon } from '../icons.jsx'
import { FieldError } from '../loan/Field.jsx'

// Zone de commentaire. POST /feedback accepte un champ comment depuis la PR #82 ; passer à false
// masque la zone, et l'avis part alors sans commentaire.
export const COMMENT_ENABLED = true

/**
 * @param {object} props
 * @param {string} props.id
 * @param {string|null} props.inferenceId
 * @param {{feedback: 'agree'|'disagree', comment: string|null}|undefined} props.saved
 *   avis déjà enregistré pour cette décision
 * @param {(saved: {feedback: 'agree'|'disagree', comment: string|null}) => void} props.onSaved
 */
export default function FeedbackPanel({ id, inferenceId, saved, onSaved }) {
  const questionId = useId()
  const commentId = useId()
  // Envoi en cours : agree, disagree, ou comment (bouton Enregistrer le commentaire).
  const [sending, setSending] = useState(null)
  const [error, setError] = useState(null)
  const [fieldError, setFieldError] = useState(null)
  const [comment, setComment] = useState(saved?.comment ?? '')
  const usable = isInferenceId(inferenceId)
  const changed = COMMENT_ENABLED && saved !== undefined && commentChanged(comment, saved)

  async function send(feedback, what) {
    setSending(what)
    setError(null)
    setFieldError(null)
    try {
      const response = await sendFeedback(inferenceId, feedback, COMMENT_ENABLED ? comment : null)
      onSaved({ feedback: response.feedback, comment: response.comment ?? null })
    } catch (caught) {
      setError(errorMessage(caught))
      setFieldError(commentError(caught))
    } finally {
      setSending(null)
    }
  }

  const status = error ? null : feedbackStatus(saved)
  return (
    <section id={id} className="card decision-panel feedback-panel" aria-label="Votre avis">
      <div className="feedback-main">
        <div id={questionId} className="feedback-question">
          Cette décision vous paraît-elle juste&nbsp;?
        </div>
        <div role="group" aria-labelledby={questionId} className="feedback-choices">
          {['agree', 'disagree'].map((feedback) => (
            <button
              key={feedback}
              type="button"
              className="btn feedback-choice"
              data-feedback={feedback}
              aria-pressed={saved?.feedback === feedback}
              aria-busy={sending === feedback || undefined}
              disabled={!usable || sending !== null}
              onClick={() => send(feedback, feedback)}
            >
              {saved?.feedback === feedback && <CheckIcon />}
              {feedback === 'agree' ? 'D’accord' : 'Pas d’accord'}
            </button>
          ))}
        </div>
        <div role="status" className="feedback-status">
          {status && (
            <>
              <CheckIcon />
              <span>{status}</span>
            </>
          )}
        </div>
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        {!usable && (
          <p className="error-message" role="alert">
            L’API n’a pas renvoyé d’identifiant d’inférence lisible&nbsp;: l’avis ne peut pas être envoyé.
          </p>
        )}
        <p className="feedback-note">
          L’avis ne sert jamais à entraîner le modèle&nbsp;: il mesure seulement l’accord des utilisateurs avec les
          décisions.
        </p>
      </div>
      {COMMENT_ENABLED && (
        <div className="feedback-comment">
          <label htmlFor={commentId} className="field-label">
            Pourquoi&nbsp;? (facultatif)
          </label>
          <textarea
            id={commentId}
            rows={3}
            maxLength={COMMENT_MAX}
            placeholder="Votre commentaire"
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={[fieldError && `${commentId}-erreur`, `${commentId}-aide`].filter(Boolean).join(' ')}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
          />
          {fieldError && <FieldError id={`${commentId}-erreur`}>{fieldError}</FieldError>}
          <div className="feedback-comment-help">
            <span id={`${commentId}-aide`}>
              N’écrivez ni nom, ni coordonnées, ni information personnelle.
              {saved === undefined && ' Le commentaire part avec votre avis.'}
            </span>
            <span className="feedback-comment-count">
              {comment.length} / {COMMENT_MAX}
            </span>
          </div>
          {saved !== undefined && (
            <div className="feedback-comment-actions">
              <span className="feedback-comment-state" role="status">
                {changed ? 'Commentaire modifié, pas encore enregistré.' : ''}
              </span>
              <button
                type="button"
                className="btn"
                aria-busy={sending === 'comment' || undefined}
                disabled={!usable || !changed || sending !== null}
                onClick={() => send(saved.feedback, 'comment')}
              >
                Enregistrer le commentaire
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
