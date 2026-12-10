import { SIMULATED } from '../api.js'
import { explainDecision } from '../explain.js'

// Carte affichée sous le formulaire : la décision de POST /predict, ou l'erreur expliquée par
// explainError (explain.js). App.jsx lui donne le focus à l'affichage : la page défile jusqu'à
// elle, et un lecteur d'écran la lit.
export default function Result({ outcome, ref }) {
  if (outcome.failure) return <Failure explanation={outcome.failure} ref={ref} />
  return <Decision response={outcome.response} ref={ref} />
}

function Decision({ response, ref }) {
  const decision = explainDecision(response)
  return (
    <section
      ref={ref}
      tabIndex={-1}
      className={decision.approved ? 'card result result-approve' : 'card result result-reject'}
      role="status"
    >
      <h2>{decision.title}</h2>
      <p>
        Probabilité de défaut : <strong>{decision.probability}</strong>, pour un seuil de décision de{' '}
        {decision.threshold}.
      </p>
      <Gauge position={decision.gauge} threshold={decision.threshold} />
      <p>{decision.reason}</p>
      <p className="hint">
        Un prêt est refusé dès que sa probabilité de défaut atteint le seuil. Ce seuil est fixé à l'entraînement
        du modèle : c'est celui qui donnait le plus grand profit sur les prêts de 2014.
      </p>
      <p className="muted">
        Modèle {response.model_name}, version {response.model_version}
        {SIMULATED && ' (réponse simulée)'}.
      </p>
      <Recording decision={decision} />
    </section>
  )
}

// Probabilité et seuil sur une même échelle de 0 à 100 %. Décorative : le texte au-dessus dit
// la même chose, d'où aria-hidden.
function Gauge({ position, threshold }) {
  return (
    <div className="gauge" aria-hidden="true">
      <div className="gauge-track">
        <div className="gauge-fill" style={{ width: `${position.probability}%` }} />
        <div className="gauge-threshold" style={{ left: `${position.threshold}%` }} />
      </div>
      <div className="gauge-label" style={{ left: `clamp(3rem, ${position.threshold}%, calc(100% - 3rem))` }}>
        seuil {threshold}
      </div>
    </div>
  )
}

// L'API ne répond 200 qu'une fois la demande enregistrée dans PostgreSQL (table inferences).
function Recording({ decision }) {
  if (SIMULATED) return <p className="muted">Réponse simulée : rien n'est enregistré.</p>
  const { recordedAt, inferenceId } = decision
  if (!recordedAt && !inferenceId) return null
  return (
    <p className="muted">
      Demande enregistrée par l'API
      {recordedAt && ` le ${recordedAt}`}
      {inferenceId && (
        <>
          , sous l'identifiant <code className="identifier">{inferenceId}</code>
        </>
      )}
      .
    </p>
  )
}

function Failure({ explanation, ref }) {
  return (
    <section ref={ref} tabIndex={-1} className="card result result-failed" role="alert">
      <h2>{explanation.title}</h2>
      <p>{explanation.message}</p>
      {explanation.details.length > 0 && (
        <ul className="error-list">
          {explanation.details.map((item, position) => (
            <li key={position}>
              <strong>{item.label}</strong> : {item.message}
            </li>
          ))}
        </ul>
      )}
      {explanation.advice && <p>{explanation.advice}</p>}
    </section>
  )
}
