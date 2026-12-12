// Rideau affiché pendant l'envoi d'un dossier : un disque sombre part du bouton d'envoi et couvre
// la page, les valeurs envoyées à POST /predict défilent, puis le rideau se lève sur la décision.
// Écran grand public : pas de vocabulaire technique. Il ne montre que ce qui part vraiment dans
// la requête ; il reste au moins ANALYSIS_MS à
// l'écran, pour que le passage du dossier à la décision se lise (voir LoanRequest.jsx).
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatFieldValue } from '../../format.js'
import { SplitText } from '../motion.jsx'

/** Durée minimale du rideau, en millisecondes. */
export const ANALYSIS_MS = 1500
/** Durée de la levée du rideau (analysis-out dans motion.css). */
export const ANALYSIS_OUT_MS = 650
// Une valeur du dossier reste ce temps-là à l'écran avant la suivante.
const ITEM_MS = 260

/**
 * @param {object} props
 * @param {'in'|'out'} props.phase  in : le rideau couvre la page ; out : il se lève
 * @param {{x: number, y: number}} props.origin  point de départ du disque, dans la fenêtre
 * @param {object} props.payload  corps envoyé à POST /predict
 * @param {import('../../schema.js').Field[]} props.fields
 */
export default function Analysis({ phase, origin, payload, fields }) {
  const sent = fields.filter((field) => payload[field.name] !== undefined)
  const [index, setIndex] = useState(0)

  useEffect(() => {
    if (sent.length < 2) return undefined
    const timer = setInterval(() => setIndex((previous) => (previous + 1) % sent.length), ITEM_MS)
    return () => clearInterval(timer)
  }, [sent.length])

  // Tant que le rideau couvre la page, rien derrière lui ne répond au clavier.
  useEffect(() => {
    if (phase !== 'in') return undefined
    const page = document.getElementById('root')
    page.inert = true
    return () => {
      page.inert = false
    }
  }, [phase])

  const field = sent[index]
  return createPortal(
    <div className="analysis" data-phase={phase} style={{ '--ox': `${origin.x}px`, '--oy': `${origin.y}px` }}>
      <div className="analysis-rings" aria-hidden="true">
        <svg viewBox="0 0 400 400" focusable="false">
          <circle className="analysis-ring analysis-ring-a" cx="200" cy="200" r="184" pathLength="100" />
          <circle className="analysis-ring analysis-ring-b" cx="200" cy="200" r="142" pathLength="100" />
          <circle className="analysis-ring analysis-ring-c" cx="200" cy="200" r="100" pathLength="100" />
        </svg>
      </div>
      <div className="analysis-text">
        <p className="analysis-title" role="status">
          <SplitText text="Analyse du dossier" />
        </p>
        {field && (
          <p className="analysis-item" aria-hidden="true">
            <span key={field.name} className="analysis-value">
              <span>{field.label}</span>
              <b>{formatFieldValue(field, payload[field.name])}</b>
            </span>
          </p>
        )}
        <p className="analysis-foot">
          {sent.length === 1 ? '1 information transmise' : `${sent.length} informations transmises`}
        </p>
        <span className="analysis-bar" aria-hidden="true" />
      </div>
    </div>,
    document.body,
  )
}
