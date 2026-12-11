// La jauge : une barre graduée, un seuil, et une valeur qui vient s'y placer.
// Elle sert à la décision (probabilité de défaut contre seuil de décision) et au verdict d'un
// entraînement (ROC-AUC contre seuil de promotion). Les places viennent de scale.js.
import { useEffect, useState } from 'react'
import { easeOut } from '../scale.js'

/**
 * Course de la valeur vers sa place : progress va de 0 à 1 en ralentissant, puis landed passe à
 * vrai. Sans animation, la valeur est à sa place dès le premier affichage.
 * @param {boolean} animate
 * @param {{delay?: number, duration?: number}} [timing]  en millisecondes
 * @returns {{progress: number, landed: boolean}}
 */
export function useReveal(animate, { delay = 500, duration = 1700 } = {}) {
  const [state, setState] = useState(() => (animate ? { progress: 0, landed: false } : { progress: 1, landed: true }))

  useEffect(() => {
    if (!animate) return undefined
    let frame = null
    let start = null
    const tick = (now) => {
      start ??= now + delay
      const elapsed = (now - start) / duration
      if (elapsed >= 1) {
        setState({ progress: 1, landed: true })
        return
      }
      setState({ progress: easeOut(elapsed), landed: false })
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
    // Une seule course, à l'arrivée sur l'écran.
  }, [])

  return state
}

// Près d'un bord, l'étiquette s'aligne sur ce bord pour rester dans la jauge.
function alignment(at) {
  if (at < 14) return 'start'
  if (at > 86) return 'end'
  return 'center'
}

/**
 * @param {object} props
 * @param {string} props.label         description lue par les lecteurs d'écran
 * @param {{at: number, label: string}[]} props.ticks  graduations, at en pourcentage de la largeur
 * @param {{at: number, label: string}} props.threshold
 * @param {number} props.markerAt      place de la valeur, en pourcentage de la largeur
 * @param {'low'|'high'} props.good    côté favorable : sous le seuil (décision) ou au-dessus (entraînement)
 * @param {boolean|null} props.outcome  null tant que la valeur court ; ensuite vrai si elle est du bon côté
 * @param {string} props.lowLabel      légende de la zone sous le seuil
 * @param {string} props.highLabel     légende de la zone à partir du seuil
 * @param {import('react').Ref<HTMLElement>} [props.markerRef]  le repère de la valeur
 */
export default function Rule({
  label,
  ticks,
  threshold,
  markerAt,
  good,
  outcome,
  lowLabel,
  highLabel,
  markerRef,
}) {
  return (
    <div className="rule" role="img" aria-label={label} data-good={good} data-outcome={outcome ?? undefined}>
      <div className="rule-threshold" style={{ left: `${threshold.at}%` }} data-align={alignment(threshold.at)}>
        <span className="rule-threshold-label">{threshold.label}</span>
      </div>
      <div className="rule-track">
        <span className="rule-trail" style={{ width: `${markerAt}%` }} />
        <span className="rule-pin" style={{ left: `${threshold.at}%` }} />
        <span ref={markerRef} className="rule-marker" style={{ left: `${markerAt}%` }} />
      </div>
      <div className="rule-ticks">
        {ticks.map((tick) => (
          <span key={tick.at} className="rule-tick" style={{ left: `${tick.at}%` }} data-align={alignment(tick.at)}>
            <span>{tick.label}</span>
          </span>
        ))}
      </div>
      <div className="rule-legend">
        <span data-side="low">{lowLabel}</span>
        <span data-side="high">{highLabel}</span>
      </div>
    </div>
  )
}
