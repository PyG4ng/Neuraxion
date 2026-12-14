// Écran 3 de la demande de prêt : le résultat de POST /predict. Sur un grand panneau sombre, la
// probabilité monte le long de la jauge jusqu'à sa place, face au seuil de décision. Quand elle
// s'arrête, la couleur du verdict envahit le panneau depuis ce point et le verdict s'affiche : des
// confettis pour un risque faible, une secousse pour un risque élevé. L'écran a la largeur des
// autres, en deux colonnes : le verdict à gauche ; à droite, l'avis, puis le modèle qui a répondu
// (version) et la ligne en base, visibles sans faire défiler. Dessous : le dossier envoyé. Le
// verdict vient de l'API, jamais recalculé : explainDecision ne fait que l'écrire.
import { useEffect, useRef, useState } from 'react'
import { SIMULATED } from '../../api.js'
import { PROBABILITY_DIGITS, explainDecision } from '../../explain.js'
import { formatPercent, formatTime } from '../../format.js'
import { marginToThreshold, scalePosition, scaleTicks } from '../../scale.js'
import { exampleLabel } from '../../schema.js'
import { burst } from '../../scene/burst.js'
import { prefersReducedMotion, pulseField } from '../../scene/RiskField.jsx'
import { ScreenTitle, SimulatedMark } from '../common.jsx'
import { ArrowLeft, ArrowRight } from '../icons.jsx'
import { SplitText, magnetic } from '../motion.jsx'
import Rule, { useReveal } from '../Rule.jsx'
import { FeedbackPanel, FilePanel, ModelPanel } from './panels.jsx'

// Décisions déjà révélées : la probabilité ne court le long de la jauge qu'à la première
// arrivée sur une décision, pas quand on y revient depuis le suivi.
const revealed = new WeakSet()

const TICKS = scaleTicks(0, 1, 10).map((tick) => ({ at: tick.at, label: formatPercent(tick.value, 0) }))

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
 * @param {{feedback: 'agree'|'disagree', comment: string|null}|undefined} props.feedback  avis déjà enregistré
 * @param {(inferenceId: string, saved: {feedback: 'agree'|'disagree', comment: string|null}) => void} props.onFeedback
 * @param {(verdict: 'approve'|'reject') => void} props.onVerdict  le verdict vient d'être révélé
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
    if (animate && marker.current) {
      const box = marker.current.getBoundingClientRect()
      const x = box.left + box.width / 2
      const y = box.top + box.height / 2
      pulseField(x, y)
      if (decision.approved) burst(x, y)
    }
    // Une seule fois, quand la probabilité s'arrête.
  }, [landed])

  const probability = response.default_probability
  const threshold = response.decision_threshold
  const margin = marginToThreshold(probability, threshold)
  const name = profile === null ? null : exampleLabel(profile)
  // Pendant la course, le chiffre suit le repère ; à l'arrivée, c'est le texte exact de la décision.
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

      <div className="decision-main">
        <section
          className="verdict rise"
          aria-label="Résultat"
          data-animated={animate || undefined}
          // La couleur du verdict part de la place de la probabilité sur la jauge.
          style={{ '--i': 1, '--fx': `${6 + 0.88 * scalePosition(probability)}%` }}
        >
          <div className="verdict-top">
            <div className="verdict-figure">
              <span className="label">Risque estimé de non-remboursement</span>
              <span
                className="verdict-number"
                aria-hidden={!landed || undefined}
                // Le chiffre garde sa taille, sauf s'il est trop long pour la colonne (decision.css).
                style={{ '--digits': shownProbability.length }}
              >
                {shownProbability}
              </span>
            </div>
            <div className="verdict-text">
              <ScreenTitle className="verdict-title" focus={focus}>
                <SplitText text={decision.title} />
              </ScreenTitle>
              <p className="verdict-reason">{decision.reason}</p>
              {SIMULATED && <SimulatedMark />}
            </div>
          </div>
          <Rule
            label={`Jauge de 0 à 100\u00a0%\u00a0: risque estimé ${decision.probability}, seuil de décision ${decision.threshold}.`}
            ticks={TICKS}
            threshold={{ at: scalePosition(threshold), label: `Seuil de décision ${decision.threshold}` }}
            markerAt={scalePosition(progress * probability)}
            outcome={landed ? decision.approved : null}
            lowLabel="Risque faible sous le seuil"
            highLabel="Risque élevé à partir du seuil"
            markerRef={marker}
          />
          <div className="verdict-bottom">
            <dl className="verdict-facts">
              <div>
                <dt className="label">Risque estimé</dt>
                <dd>{decision.probability}</dd>
              </div>
              <div>
                <dt className="label">Seuil de décision</dt>
                <dd>{decision.threshold}</dd>
              </div>
              <div>
                <dt className="label">Écart</dt>
                <dd>{margin.text}</dd>
              </div>
            </dl>
            <button type="button" className="btn btn-lg verdict-next magnetic" onClick={onNew} {...magnetic}>
              Nouvelle demande
              <ArrowRight />
            </button>
          </div>
        </section>
        <div className="decision-side">
          <FeedbackPanel
            inferenceId={decision.inferenceId}
            saved={feedback}
            onSaved={(value) => onFeedback(decision.inferenceId, value)}
          />
          <ModelPanel response={response} thresholdText={decision.threshold} />
        </div>
      </div>
      <FilePanel fields={fields} payload={payload} profile={profile} />
    </div>
  )
}
