// Écran 3 de la demande de prêt : le résultat de POST /predict, sur une carte claire. Le niveau de
// risque de défaut (faible ou élevé), la probabilité estimée, puis la jauge où elle vient se placer
// face au seuil. Dessous : l'avis de l'agent, puis le dossier envoyé. Le niveau vient de la
// décision de l'API, jamais recalculé : explainDecision ne fait que l'écrire.
import { useEffect, useRef, useState } from 'react'
import { SIMULATED } from '../../api.js'
import { PROBABILITY_DIGITS, explainDecision } from '../../explain.js'
import { formatPercent, formatTime } from '../../format.js'
import { scalePosition, scaleTicks } from '../../scale.js'
import { exampleLabel } from '../../schema.js'
import { prefersReducedMotion, pulseField } from '../../scene/RiskField.jsx'
import { Reference, ScreenTitle, SimulatedMark } from '../common.jsx'
import { ArrowLeft, ArrowRight, CheckCircleIcon, WarningIcon } from '../icons.jsx'
import Rule, { useReveal } from '../Rule.jsx'
import { FeedbackPanel, FilePanel } from './panels.jsx'

// Résultats déjà révélés : la probabilité ne court le long de la jauge qu'à la première arrivée
// sur un résultat, pas quand on y revient depuis le suivi.
const revealed = new WeakSet()

const TICKS = scaleTicks(0, 1, 4).map((tick) => ({ at: tick.at, label: formatPercent(tick.value, 0) }))

/**
 * @typedef {object} Prediction  un résultat reçu, avec ce qu'il faut pour le réafficher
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
 * @param {{feedback: 'agree'|'disagree', comment: string|null}|undefined} props.feedback  avis déjà enregistré
 * @param {(inferenceId: string, saved: {feedback: 'agree'|'disagree', comment: string|null}) => void} props.onFeedback
 * @param {(verdict: 'approve'|'reject') => void} props.onVerdict  le résultat vient d'être révélé
 * @param {boolean} props.focus
 */
export default function Decision({ prediction, fields, onEdit, onNew, feedback, onFeedback, onVerdict, focus }) {
  const { response, payload, profile, sentAt } = prediction
  const decision = explainDecision(response)
  const [animate] = useState(() => !revealed.has(prediction) && !prefersReducedMotion())
  const { progress, landed } = useReveal(animate)
  const marker = useRef(null)

  useEffect(() => {
    revealed.add(prediction)
  }, [prediction])

  useEffect(() => {
    if (!landed) return
    onVerdict(decision.approved ? 'approve' : 'reject')
    // Une onde discrète part du repère, dans le fond animé.
    if (animate && marker.current) {
      const box = marker.current.getBoundingClientRect()
      pulseField(box.left + box.width / 2, box.top + box.height / 2)
    }
    // Une seule fois, quand la probabilité s'arrête.
  }, [landed])

  const probability = response.default_probability
  const threshold = response.decision_threshold
  const name = profile === null ? null : exampleLabel(profile)
  // Pendant la course, le chiffre suit le repère ; à l'arrivée, c'est le texte exact du résultat.
  const shownProbability = landed
    ? decision.probability
    : formatPercent(progress * probability, PROBABILITY_DIGITS, PROBABILITY_DIGITS)

  return (
    <div className="screen decision-screen reveal" data-landed={landed || undefined} data-approved={decision.approved}>
      <div className="decision-topline rise">
        <button type="button" className="back-link" onClick={onEdit}>
          <ArrowLeft size={16} />
          Modifier le dossier
        </button>
        <span className="decision-sent">
          {name ? `Dossier ${name}` : 'Nouveau dossier'}, demande envoyée à {formatTime(sentAt)}
        </span>
      </div>

      <section className="card result rise" aria-label="Résultat" style={{ '--i': 1 }}>
        <div className="result-head">
          <span className="result-icon">
            {decision.approved ? <CheckCircleIcon size={26} /> : <WarningIcon size={26} />}
          </span>
          <ScreenTitle className="result-title" focus={focus}>
            {decision.title}
          </ScreenTitle>
          {SIMULATED && <SimulatedMark />}
        </div>
        <p className="result-figure">
          <span className="result-number" aria-hidden={!landed || undefined}>
            {shownProbability}
          </span>
          <span className="result-unit">de risque estimé de non-remboursement</span>
        </p>
        <p className="result-reason">{decision.reason}</p>
        <Rule
          label={`Jauge de 0 à 100 % : risque estimé ${decision.probability}, seuil ${decision.threshold}.`}
          ticks={TICKS}
          threshold={{ at: scalePosition(threshold), label: `Seuil ${decision.threshold}` }}
          markerAt={scalePosition(progress * probability)}
          outcome={landed ? decision.approved : null}
          lowLabel="Risque faible"
          highLabel="Risque élevé"
          markerRef={marker}
        />
        <div className="result-foot">
          <div className="result-reference">
            <span className="label">Référence</span>
            <Reference inferenceId={decision.inferenceId} />
          </div>
          <button type="button" className="btn btn-primary" onClick={onNew}>
            Nouvelle demande
            <ArrowRight />
          </button>
        </div>
      </section>

      <FeedbackPanel
        inferenceId={decision.inferenceId}
        saved={feedback}
        onSaved={(value) => onFeedback(decision.inferenceId, value)}
      />
      <FilePanel fields={fields} payload={payload} profile={profile} />
    </div>
  )
}
