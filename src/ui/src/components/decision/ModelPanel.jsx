// Onglet Le modèle (A6) : la version du modèle qui a pris la décision, et la ligne créée dans la
// table inferences, avec de quoi la montrer dans psql.
import { formatDayTime, readDate } from '../../format.js'
import { inferenceQuery, isInferenceId } from '../../inference.js'
import CopyButton, { CopyStatus } from './CopyButton.jsx'
import useCopy from './useCopy.js'

/**
 * @param {object} props
 * @param {string} props.id
 * @param {object} props.response    réponse de POST /predict
 * @param {string} props.thresholdText  seuil écrit comme sur la décision (« 31 % »)
 */
export default function ModelPanel({ id, response, thresholdText }) {
  const inferenceId = isInferenceId(response.inference_id) ? response.inference_id : null
  const query = inferenceQuery(inferenceId)
  const createdAt = readDate(response.created_at)
  const { copied, message, copy } = useCopy()
  return (
    <section id={id} className="card decision-panel model-panel" aria-label="Le modèle">
      <dl className="model-facts">
        <div>
          <dt>Modèle</dt>
          <dd>{response.model_name}</dd>
        </div>
        <div>
          <dt>Version</dt>
          <dd>{response.model_version}</dd>
        </div>
        <div>
          <dt>Seuil de décision</dt>
          <dd>{thresholdText}</dd>
        </div>
        <div>
          <dt>Heure de la demande</dt>
          <dd>{createdAt ? formatDayTime(createdAt) : 'Non renvoyée par l’API'}</dd>
        </div>
      </dl>
      <div className="model-row">
        <div className="model-row-title">Ligne créée en base, table inferences</div>
        {inferenceId ? (
          <>
            <p id={`${id}-uuid`} className="code-box code-id">
              {inferenceId}
            </p>
            <div className="model-actions">
              <CopyButton
                label="Copier l’identifiant"
                copied={copied === 'id'}
                onClick={() => copy('id', inferenceId, `${id}-uuid`)}
              />
              <CopyButton
                label="Copier la requête SQL"
                copied={copied === 'sql'}
                onClick={() => copy('sql', query, `${id}-sql`)}
              />
            </div>
            <CopyStatus message={message} />
            <pre id={`${id}-sql`} className="code-box">
              {query}
            </pre>
          </>
        ) : (
          <p className="muted">L’API n’a pas renvoyé d’identifiant d’inférence lisible.</p>
        )}
      </div>
    </section>
  )
}
