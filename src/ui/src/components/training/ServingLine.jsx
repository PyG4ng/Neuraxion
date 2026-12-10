// Ligne « Modèle en service » en haut de l'onglet Entraînement, lue dans GET /health. Elle change
// après une promotion.
import { formatPercent } from '../../format.js'
import { StatusIcon } from '../icons.jsx'

/** @param {{health: import('../../health.js').Health}} props */
export default function ServingLine({ health }) {
  const { model } = health
  let content
  if (model) {
    content = (
      <>
        Modèle en service&nbsp;:{' '}
        <b>
          {model.name}, version {model.version}
        </b>{' '}
        · seuil de décision {formatPercent(model.decision_threshold)}
      </>
    )
  } else if (health.state === 'no-model' || health.state === 'no-database') {
    content = <>Modèle en service&nbsp;: aucun</>
  } else if (health.state === 'checking') {
    content = <>Modèle en service&nbsp;: vérification…</>
  } else {
    content = <>Modèle en service&nbsp;: inconnu, l’API n’a pas répondu</>
  }
  const shape = model ? 'ok' : health.state === 'no-database' ? 'no-model' : health.state
  return (
    <div className="serving-line">
      <StatusIcon state={shape} />
      <span>{content}</span>
    </div>
  )
}
