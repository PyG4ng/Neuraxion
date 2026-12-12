// Le fond animé, derrière toute l'interface (voir field.js). Purement décoratif : caché des
// lecteurs d'écran, figé sur une image quand le système demande moins d'animations.
import { useEffect, useRef } from 'react'
import { createField } from './field.js'

// Le fond en service, pour pulseField : un seul par page.
let current = null

/** Vrai quand le système demande de réduire les animations. */
export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Lance une onde depuis un point de la page (coordonnées du viewport), quand un verdict tombe. */
export function pulseField(clientX, clientY) {
  current?.pulse(clientX, clientY)
}

/**
 * @param {object} props
 * @param {'idle'|'approve'|'reject'|'training'} props.mood
 */
export default function RiskField({ mood }) {
  const canvas = useRef(null)
  const field = useRef(null)

  useEffect(() => {
    field.current = createField(canvas.current, { still: prefersReducedMotion() })
    current = field.current
    return () => {
      field.current?.destroy()
      field.current = null
      current = null
    }
  }, [])

  useEffect(() => {
    field.current?.setMood(mood)
  }, [mood])

  return <canvas ref={canvas} className="backdrop" aria-hidden="true" />
}
