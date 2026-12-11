// Écran 3 de la demande de prêt (A5) : la décision de POST /predict. Le tampon, le verdict, les
// deux chiffres et la jauge en grand ; dessous, trois onglets fermés au départ.
// Le verdict vient de l'API, jamais recalculé : explainDecision ne fait que l'écrire.
import { useEffect, useId, useState } from 'react'
import { SIMULATED } from '../../api.js'
import { explainDecision } from '../../explain.js'
import { formatTime } from '../../format.js'
import { exampleLabel } from '../../schema.js'
import Gauge from '../Gauge.jsx'
import { personOf } from '../Person.jsx'
import Stamp from '../Stamp.jsx'
import { ArrowLeft, Chevron, VerdictIcon } from '../icons.jsx'
import ScreenTitle from '../loan/ScreenTitle.jsx'
import { SimulatedPill } from '../status/Simulated.jsx'
import FeedbackPanel from './FeedbackPanel.jsx'
import FilePanel from './FilePanel.jsx'
import ModelPanel from './ModelPanel.jsx'

// Décisions déjà animées : le tampon et l'aiguille ne bougent qu'à la première arrivée sur une
// décision, pas quand on y revient.
const animated = new WeakSet()

const TABS = [
  { id: 'dossier', label: 'Le dossier' },
  { id: 'modele', label: 'Le modèle' },
  { id: 'avis', label: 'Votre avis' },
]

/**
 * @typedef {object} Prediction  une décision reçue, avec ce qu'il faut pour la réafficher
 * @property {object} response   réponse 200 de POST /predict, contrôlée par checkPrediction
 * @property {object} payload    corps envoyé à POST /predict
 * @property {string|null} profile  exemple de départ, null pour un dossier vierge
 * @property {Date} sentAt       heure d'envoi de la demande
 */

/**
 * @param {object} props
 * @param {Prediction} props.prediction
 * @param {import('../../schema.js').Field[]} props.fields
 * @param {() => void} props.onEdit   retour au dossier, avec les mêmes valeurs
 * @param {() => void} props.onNew    retour au choix d'un dossier
 * @param {{feedback: 'agree'|'disagree', comment: string|null}|undefined} props.feedback  avis déjà enregistré pour cette décision
 * @param {(inferenceId: string, saved: {feedback: 'agree'|'disagree', comment: string|null}) => void} props.onFeedback
 * @param {boolean} props.focus
 */
export default function Decision({ prediction, fields, onEdit, onNew, feedback, onFeedback, focus }) {
  const { response, payload, profile, sentAt } = prediction
  const decision = explainDecision(response)
  const [animate] = useState(() => !animated.has(prediction))
  const [openTab, setOpenTab] = useState(null)
  const baseId = useId()

  useEffect(() => {
    animated.add(prediction)
  }, [prediction])

  const name = profile === null ? null : exampleLabel(profile)
  const fileName = name ? `le dossier ${name}` : 'le nouveau dossier'
  const panelId = (tab) => `${baseId}-${tab}`

  return (
    <div className="screen decision-screen">
      <div className="decision-topline">
        <button type="button" className="back-link" onClick={onEdit}>
          <ArrowLeft />
          Modifier le dossier
        </button>
        <span className="decision-sent">
          {name ? `Dossier ${name}` : 'Nouveau dossier'}, demande envoyée à {formatTime(sentAt)}
        </span>
        <button type="button" className="btn decision-new" onClick={onNew}>
          Nouvelle demande
        </button>
      </div>

      <section className="card decision" aria-label="Décision" data-approved={decision.approved}>
        <div className="decision-stamp">
          <Stamp approved={decision.approved} person={personOf(profile)} fileName={fileName} animate={animate} />
        </div>
        <div className="decision-verdict">
          <div className="verdict-line">
            <ScreenTitle className="verdict" focus={focus}>
              <VerdictIcon kind={decision.approved ? 'approved' : 'rejected'} size={50} />
              {decision.title}
            </ScreenTitle>
            {SIMULATED && <SimulatedPill />}
          </div>
          <p className="verdict-reason">{decision.reason}</p>
          <dl className="figures">
            <div>
              <dt>Probabilité de défaut</dt>
              <dd>{decision.probability}</dd>
            </div>
            <div>
              <dt>Seuil de décision</dt>
              <dd>{decision.threshold}</dd>
            </div>
          </dl>
        </div>
        <div className="decision-gauge">
          <Gauge
            probability={response.default_probability}
            threshold={response.decision_threshold}
            probabilityText={decision.probability}
            thresholdText={decision.threshold}
            approved={decision.approved}
            animate={animate}
          />
        </div>
      </section>

      <div className="decision-tabs">
        {TABS.map((tab) => {
          const open = openTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              className="decision-tab"
              aria-expanded={open}
              aria-controls={open ? panelId(tab.id) : undefined}
              onClick={() => setOpenTab(open ? null : tab.id)}
            >
              {tab.label}
              <Chevron open={open} />
            </button>
          )
        })}
        {openTab === null && (
          <span className="decision-tabs-hint">Fermés au départ&nbsp;: un clic ouvre le détail juste ici.</span>
        )}
      </div>

      {openTab === 'dossier' && (
        <FilePanel id={panelId('dossier')} fields={fields} payload={payload} profile={profile} />
      )}
      {openTab === 'modele' && (
        <ModelPanel id={panelId('modele')} response={response} thresholdText={decision.threshold} />
      )}
      {openTab === 'avis' && (
        <FeedbackPanel
          id={panelId('avis')}
          inferenceId={decision.inferenceId}
          saved={feedback}
          onSaved={(value) => onFeedback(decision.inferenceId, value)}
        />
      )}
    </div>
  )
}
