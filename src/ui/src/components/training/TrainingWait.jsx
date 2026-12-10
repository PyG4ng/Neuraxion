// Temps 2 de l'entraînement (B2) : la réponse n'arrive qu'à la fin, sans étape intermédiaire.
// Le temps écoulé et une scène en boucle, jamais de barre de progression ni de pourcentage.
import { useEffect, useState } from 'react'
import waitSvg from '../../drawings/entrainement-en-cours.svg?raw'
import { formatElapsed, formatTime } from '../../format.js'
import Drawing from '../Drawing.jsx'

/**
 * @param {object} props
 * @param {string} props.preset
 * @param {Date} props.startedAt
 */
export default function TrainingWait({ preset, startedAt }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <section className="card training-wait" aria-label="Entraînement en cours" aria-busy="true">
      <Drawing svg={waitSvg} className="training-wait-art" />
      <div role="timer" aria-label="Temps écoulé" className="training-timer">
        {formatElapsed(now - startedAt.getTime())}
      </div>
      <p className="training-wait-text">
        Entraînement {preset} lancé à {formatTime(startedAt)}. La réponse arrive d’un coup, à la fin.
      </p>
      <p className="training-wait-note">
        Les onglets Demande de prêt et Historique restent utilisables pendant l’attente.
      </p>
      <button type="button" className="btn btn-primary btn-lg" disabled>
        Lancer l’entraînement
      </button>
    </section>
  )
}
