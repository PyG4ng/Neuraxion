// Le mouvement de l'interface : texte qui arrive lettre par lettre, chiffres qui défilent jusqu'à
// leur valeur, boutons aimantés, bandeau défilant. Tout s'efface quand le système demande moins
// d'animations (voir aussi base.css).
import { Fragment, useEffect, useRef, useState } from 'react'
import { letterUnits } from '../letters.js'
import { easeOut } from '../scale.js'
import { prefersReducedMotion } from '../scene/RiskField.jsx'

/**
 * Texte dont les lettres arrivent l'une après l'autre. Les lecteurs d'écran lisent le texte
 * entier, une seule fois ; les mots restent insécables.
 * @param {object} props
 * @param {string} props.text
 * @param {number} [props.start]  rang de la première lettre, pour enchaîner deux textes
 */
export function SplitText({ text, start = 0 }) {
  let rank = start
  return (
    <span className="split">
      <span className="visually-hidden">{text}</span>
      <span aria-hidden="true">
        {text.split(' ').map((word, index) => (
          <Fragment key={`${word}-${index}`}>
            {index > 0 && ' '}
            <span className="split-word">
              {letterUnits(word).map((letter, position) => {
                rank += 1
                return (
                  <span key={position} className="split-letter" style={{ '--n': rank }}>
                    {letter}
                  </span>
                )
              })}
            </span>
          </Fragment>
        ))}
      </span>
    </span>
  )
}

/**
 * Nombre qui défile de sa valeur d'avant jusqu'à la nouvelle. Il repart de zéro chaque fois que
 * l'écran qui le porte redevient visible (active).
 * @param {number} target
 * @param {{active?: boolean, duration?: number}} [options]  duration en millisecondes
 * @returns {number}  la valeur à afficher maintenant
 */
export function useCountUp(target, { active = true, duration = 1100 } = {}) {
  const [value, setValue] = useState(() => (prefersReducedMotion() ? target : 0))
  const shown = useRef(0)

  useEffect(() => {
    if (prefersReducedMotion()) {
      setValue(target)
      return undefined
    }
    if (!active) {
      shown.current = 0
      setValue(0)
      return undefined
    }
    const origin = shown.current
    const start = performance.now()
    let frame = null
    const tick = (now) => {
      const progress = Math.min(1, (now - start) / duration)
      shown.current = origin + (target - origin) * easeOut(progress)
      setValue(progress === 1 ? target : shown.current)
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, active, duration])

  return value
}

/**
 * Nombre entier qui défile jusqu'à sa valeur. Pendant la course, running écrit la valeur du
 * moment ; à l'arrivée, format écrit la valeur exacte.
 * @param {object} props
 * @param {number} props.value
 * @param {boolean} [props.active]  l'écran qui porte le nombre est affiché
 * @param {(value: number) => string} [props.format]
 * @param {(value: number) => string} [props.running]
 */
export function Count({ value, active = true, format = String, running = (shown) => String(Math.round(shown)) }) {
  const shown = useCountUp(value, { active })
  return shown === value ? format(value) : running(shown)
}

/** Vrai si un effet qui suit le pointeur peut jouer : à la souris, et si les animations sont permises. */
export function followsPointer(event) {
  return event.pointerType === 'mouse' && !prefersReducedMotion()
}

/** Gestionnaires d'un bouton aimanté : il se déplace un peu vers le pointeur qui l'approche. */
export const magnetic = {
  onPointerMove(event) {
    if (!followsPointer(event)) return
    const element = event.currentTarget
    const box = element.getBoundingClientRect()
    element.style.setProperty('--tx', `${(event.clientX - box.left - box.width / 2) * 0.28}px`)
    element.style.setProperty('--ty', `${(event.clientY - box.top - box.height / 2) * 0.4}px`)
  },
  onPointerLeave(event) {
    event.currentTarget.style.setProperty('--tx', '0px')
    event.currentTarget.style.setProperty('--ty', '0px')
  },
}

/** Trait fin, en haut de la page, qui grandit avec le défilement (voir motion.css). Décor. */
export function ScrollProgress() {
  return <div className="scroll-progress" aria-hidden="true" />
}

/**
 * Bandeau de mots qui défile sans fin. Décor : caché des lecteurs d'écran.
 * @param {object} props
 * @param {string[]} props.words
 */
export function Marquee({ words }) {
  const run = (
    <span className="marquee-run">
      {words.map((word) => (
        <span key={word} className="marquee-word">
          {word}
          <span className="marquee-mark" />
        </span>
      ))}
    </span>
  )
  return (
    <div className="marquee" aria-hidden="true">
      <div className="marquee-track">
        {run}
        {run}
        {run}
      </div>
    </div>
  )
}
