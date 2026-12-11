// Onglet Historique (C1, C2) : la frise de la séance et le détail du point choisi. L'historique
// vit dans l'état de la page (App.jsx) : il disparaît au rechargement.
import { useId, useState } from 'react'
import emptySvg from '../../drawings/frise-vide.svg?raw'
import Drawing from '../Drawing.jsx'
import ScreenTitle from '../loan/ScreenTitle.jsx'
import PointDetail from './PointDetail.jsx'
import Timeline from './Timeline.jsx'

/**
 * @param {object} props
 * @param {boolean} props.active  onglet affiché (la frise ne défile pas tant qu'elle est cachée)
 * @param {(import('../../history.js').PredictionEntry|import('../../history.js').TrainingEntry)[]} props.entries
 * @param {Record<string, {feedback: 'agree'|'disagree', comment: string|null}>} props.feedbacks  avis et commentaire,
 *   par identifiant d'inférence
 * @param {() => void} props.onClear
 * @param {(prediction: object) => void} props.onReopen  réaffiche une décision dans l'onglet Demande de prêt
 */
export default function HistoryTab({ active, entries, feedbacks, onClear, onReopen }) {
  // Point choisi ; sans choix, ou si le point a été vidé, le dernier point de la séance.
  const [chosenId, setChosenId] = useState(null)
  const titleId = useId()
  const chosen = entries.find((entry) => entry.id === chosenId) ?? entries.at(-1) ?? null
  const feedbackOf = (entry) =>
    entry.kind === 'prediction' ? feedbacks[entry.prediction.response.inference_id] : undefined

  function clear() {
    onClear()
    setChosenId(null)
    // Le bouton Vider devient inactif : le focus va au titre plutôt que de se perdre.
    document.getElementById(titleId)?.focus()
  }

  return (
    <div className="screen history-screen">
      <div className="history-head">
        <div>
          <ScreenTitle id={titleId} className="screen-title history-title">
            Historique de la séance
          </ScreenTitle>
          <p className="lead">Gardé seulement dans cette page&nbsp;: il disparaît au rechargement.</p>
        </div>
        <button type="button" className="btn history-clear" disabled={entries.length === 0} onClick={clear}>
          Vider
        </button>
      </div>
      {chosen === null ? (
        <section className="card history-empty" aria-label="Frise de la séance">
          <Drawing svg={emptySvg} className="history-empty-drawing" />
          <p>Rien pour l’instant. Les prédictions et les entraînements de la séance apparaîtront ici.</p>
        </section>
      ) : (
        <>
          <Timeline
            active={active}
            entries={entries}
            feedbackOf={feedbackOf}
            chosenId={chosen.id}
            onChoose={setChosenId}
          />
          <PointDetail entry={chosen} feedback={feedbackOf(chosen)} onReopen={onReopen} />
        </>
      )}
    </div>
  )
}
