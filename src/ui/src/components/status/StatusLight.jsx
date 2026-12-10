// Voyant d'état, à droite des onglets : la forme et le mot de l'état, et le détail au clic
// (écran D1 du kit). Échap ou un clic ailleurs referme le détail.
import { useEffect, useId, useRef, useState } from 'react'
import { formatTime } from '../../format.js'
import { HEALTH_LABELS, statusRows } from '../../health.js'
import { Chevron, RefreshIcon, StatusIcon } from '../icons.jsx'

/**
 * @param {object} props
 * @param {import('../../health.js').Health} props.health
 * @param {Date|null} props.checkedAt  heure de la dernière réponse lue
 * @param {boolean} props.checking     lecture de GET /health en cours
 * @param {() => void} props.onRefresh
 */
export default function StatusLight({ health, checkedAt, checking, onRefresh }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const button = useRef(null)
  const popoverId = useId()
  const titleId = useId()

  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    const onPointer = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  const { rows, threshold } = statusRows(health)
  return (
    <div className="status" ref={root}>
      <button
        ref={button}
        type="button"
        className="status-light"
        data-state={health.state}
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((value) => !value)}
      >
        <StatusIcon state={health.state} />
        <span>
          <span className="visually-hidden">État du système : </span>
          {HEALTH_LABELS[health.state]}
        </span>
        <span className="chevron">
          <Chevron open={open} />
        </span>
      </button>
      <section id={popoverId} className="status-popover" aria-labelledby={titleId} hidden={!open}>
        <h2 id={titleId}>État du système</h2>
        <p className="status-checked" aria-live="polite">
          {checkedAt ? `Vérifié à ${formatTime(checkedAt)}` : 'Vérification en cours…'}
        </p>
        <ul className="status-rows">
          {rows.map((row) => (
            <li key={row.text}>
              <StatusIcon state={row.state} />
              <span>{row.text}</span>
            </li>
          ))}
          {threshold && <li className="status-threshold">Seuil de décision&nbsp;: {threshold}</li>}
        </ul>
        <button type="button" className="btn btn-sm" onClick={onRefresh} disabled={checking}>
          <RefreshIcon />
          Actualiser
        </button>
      </section>
    </div>
  )
}
