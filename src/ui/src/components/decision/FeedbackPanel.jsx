// Onglet Votre avis (A7) : d'accord ou pas d'accord avec la décision, envoyé à POST /feedback.
// Un nouvel avis remplace le précédent. L'avis ne sert jamais à entraîner le modèle.
import { useId, useState } from 'react'
import { sendFeedback } from '../../api.js'
import { isInferenceId } from '../../inference.js'
import { errorMessage } from '../../messages.js'
import { CheckIcon } from '../icons.jsx'

// Zone de commentaire : codée, mais masquée tant que l'API n'accepte pas de champ comment dans
// POST /feedback. Passer à true quand une PR l'aura ajouté côté API.
export const COMMENT_ENABLED = false
const COMMENT_MAX = 500

const FEEDBACK_WORDS = { agree: 'd’accord', disagree: 'pas d’accord' }

/**
 * @param {object} props
 * @param {string} props.id
 * @param {string|null} props.inferenceId
 * @param {'agree'|'disagree'|undefined} props.saved   avis déjà enregistré pour cette décision
 * @param {(feedback: 'agree'|'disagree') => void} props.onSaved
 */
export default function FeedbackPanel({ id, inferenceId, saved, onSaved }) {
  const questionId = useId()
  const [sending, setSending] = useState(null)
  const [error, setError] = useState(null)
  const usable = isInferenceId(inferenceId)

  async function choose(feedback) {
    setSending(feedback)
    setError(null)
    try {
      await sendFeedback(inferenceId, feedback)
      onSaved(feedback)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSending(null)
    }
  }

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
              aria-pressed={saved === feedback}
              aria-busy={sending === feedback || undefined}
              disabled={!usable || sending !== null}
              onClick={() => choose(feedback)}
            >
              {saved === feedback && <CheckIcon />}
              {feedback === 'agree' ? 'D’accord' : 'Pas d’accord'}
            </button>
          ))}
        </div>
        <div role="status" className="feedback-status">
          {saved && !error && (
            <>
              <CheckIcon />
              <span>Avis enregistré&nbsp;: {FEEDBACK_WORDS[saved]}. Vous pouvez en changer à tout moment.</span>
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
      {COMMENT_ENABLED && <CommentField />}
    </section>
  )
}

function CommentField() {
  const fieldId = useId()
  const [comment, setComment] = useState('')
  return (
    <div className="feedback-comment">
      <label htmlFor={fieldId} className="field-label">
        Pourquoi&nbsp;? (facultatif)
      </label>
      <textarea
        id={fieldId}
        rows={3}
        maxLength={COMMENT_MAX}
        placeholder="Votre commentaire"
        aria-describedby={`${fieldId}-aide`}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
      />
      <div className="feedback-comment-help">
        <span id={`${fieldId}-aide`}>N’écrivez ni nom, ni coordonnées, ni information personnelle.</span>
        <span className="feedback-comment-count">
          {comment.length} / {COMMENT_MAX}
        </span>
      </div>
    </div>
  )
}
