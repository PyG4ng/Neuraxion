// Autour du résultat : sa référence (la ligne créée en base), l'avis de l'agent, et le dossier
// envoyé. Le modèle qui a répondu n'y est pas : c'est l'affaire de l'Espace technique.
// L'avis : d'accord ou pas d'accord, et un commentaire facultatif, envoyés ensemble à
// POST /feedback. Un nouvel avis remplace le précédent, commentaire compris : le texte de la zone
// part donc avec chaque clic, et la zone reprend le commentaire enregistré.
import { useId, useState } from 'react'
import { sendFeedback } from '../../api.js'
import { COMMENT_MAX, commentChanged, commentError, feedbackStatus } from '../../feedback.js'
import { formatFieldValue } from '../../format.js'
import { isInferenceId } from '../../inference.js'
import { errorMessage } from '../../messages.js'
import { exampleLabel } from '../../schema.js'
import { CopyButton, CopyStatus, useCopy } from '../common.jsx'
import { CheckIcon, Chevron } from '../icons.jsx'
import { FieldError } from '../loan/fields.jsx'

/**
 * Référence du résultat : l'identifiant de sa ligne dans la table inferences, à donner à l'équipe
 * technique pour retrouver la demande. La commande psql qui montre ces lignes est dans la visite
 * guidée.
 * @param {object} props
 * @param {string|null} props.inferenceId
 */
export function Reference({ inferenceId }) {
  const id = useId()
  const { copied, message, copy } = useCopy()
  if (!isInferenceId(inferenceId)) {
    return <p className="result-reference muted">L’API n’a pas renvoyé de référence lisible.</p>
  }
  return (
    <div className="result-reference">
      <span className="label">Référence</span>
      <code id={id} className="result-reference-code">
        {inferenceId}
      </code>
      <CopyButton label="Copier" copied={copied === 'reference'} onClick={() => copy('reference', inferenceId, id)} />
      <CopyStatus message={message} />
    </div>
  )
}

/**
 * D'accord ou pas d'accord avec la décision, envoyé à POST /feedback. Un nouvel avis remplace le
 * précédent. L'avis ne sert jamais à entraîner le modèle.
 * @param {object} props
 * @param {string|null} props.inferenceId
 * @param {{feedback: 'agree'|'disagree', comment: string|null}|undefined} props.saved
 *   avis déjà enregistré pour cette décision
 * @param {(saved: {feedback: 'agree'|'disagree', comment: string|null}) => void} props.onSaved
 */
export function FeedbackPanel({ inferenceId, saved, onSaved }) {
  const questionId = useId()
  const commentId = useId()
  // Envoi en cours : agree, disagree, ou comment (bouton Enregistrer le commentaire).
  const [sending, setSending] = useState(null)
  const [error, setError] = useState(null)
  const [fieldError, setFieldError] = useState(null)
  const [comment, setComment] = useState(saved?.comment ?? '')
  const usable = isInferenceId(inferenceId)
  const changed = saved !== undefined && commentChanged(comment, saved)

  async function send(feedback, what) {
    setSending(what)
    setError(null)
    setFieldError(null)
    try {
      const response = await sendFeedback(inferenceId, feedback, comment)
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
    <section className="card panel feedback-panel" aria-labelledby={questionId}>
      <h2 className="label">Votre avis</h2>
      <p id={questionId} className="feedback-question">
        Êtes-vous d’accord avec cette évaluation&nbsp;?
      </p>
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
            {saved?.feedback === feedback && <CheckIcon size={16} />}
            {feedback === 'agree' ? 'D’accord' : 'Pas d’accord'}
          </button>
        ))}
      </div>
      <div className="feedback-comment">
        <label htmlFor={commentId} className="field-label">
          Pourquoi&nbsp;? (facultatif)
        </label>
        <textarea
          id={commentId}
          className="field-input feedback-comment-text"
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
          <span id={`${commentId}-aide`} className="field-hint">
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
              className="btn btn-sm"
              aria-busy={sending === 'comment' || undefined}
              disabled={!usable || !changed || sending !== null}
              onClick={() => send(saved.feedback, 'comment')}
            >
              Enregistrer le commentaire
            </button>
          </div>
        )}
      </div>
      <p role="status" className="feedback-status">
        {status}
      </p>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {!usable && (
        <p className="error-message" role="alert">
          L’API n’a pas renvoyé d’identifiant de décision lisible&nbsp;: l’avis ne peut pas être envoyé.
        </p>
      )}
      <p className="field-hint">
        L’avis ne sert jamais à entraîner le modèle&nbsp;: il mesure seulement l’accord des utilisateurs avec
        les évaluations.
      </p>
    </section>
  )
}

const COLUMNS = 3

/**
 * Les valeurs envoyées à POST /predict, repliées au départ.
 * @param {object} props
 * @param {import('../../schema.js').Field[]} props.fields
 * @param {object} props.payload    corps envoyé à POST /predict
 * @param {string|null} props.profile  exemple de départ, null pour un dossier vierge
 */
export function FilePanel({ fields, payload, profile }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const perColumn = Math.ceil(fields.length / COLUMNS)
  const columns = Array.from({ length: COLUMNS }, (_, index) =>
    fields.slice(index * perColumn, (index + 1) * perColumn),
  ).filter((column) => column.length > 0)
  return (
    <section className="card panel file-panel">
      <button type="button" className="fold" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span>Le dossier envoyé</span>
        <span className="fold-note">
          {profile === null ? 'sans exemple de départ' : `exemple de départ\u00a0: ${exampleLabel(profile)}`}
        </span>
        <Chevron open={open} />
      </button>
      <div id={id} className="file-panel-columns" hidden={!open}>
        {columns.map((column) => (
          <table key={column[0].name} className="values-table">
            <tbody>
              {column.map((field) => (
                <tr key={field.name}>
                  <th scope="row">{field.label}</th>
                  <td>{formatFieldValue(field, payload[field.name] ?? null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </section>
  )
}
