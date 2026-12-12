// Petits éléments partagés par les écrans : titre d'écran, bouton Copier, référence d'un résultat,
// marque « réponse simulée », encadré d'erreur.
import { useEffect, useId, useRef, useState } from 'react'
import { isInferenceId } from '../inference.js'
import { CheckIcon, CopyIcon, WarningIcon } from './icons.jsx'

/**
 * Titre principal d'un écran. Quand l'utilisateur change d'écran, le titre prend le focus : un
 * lecteur d'écran annonce le nouvel écran et la touche Tab repart du haut. Au chargement de la
 * page, le focus reste où le navigateur le met (focus vaut false). level vaut 2 pour le titre d'une
 * étape à l'intérieur d'une page qui a déjà son titre.
 */
export function ScreenTitle({ children, id, className = 'screen-title', focus = false, level = 1 }) {
  const Tag = level === 2 ? 'h2' : 'h1'
  const title = useRef(null)
  useEffect(() => {
    if (focus) title.current?.focus({ preventScroll: true })
    // Seulement à l'arrivée sur l'écran.
  }, [])
  return (
    <Tag ref={title} id={id} tabIndex={-1} className={className}>
      {children}
    </Tag>
  )
}

const COPY_MESSAGE_MS = 3000

/**
 * Copie dans le presse-papiers, avec le message qui la confirme. Si le navigateur refuse (page
 * ouverte comme un fichier, permission refusée), le texte est sélectionné à l'écran pour être
 * copié au clavier.
 * @returns {{copied: string|null, message: string, copy: (key: string, text: string, targetId: string) => Promise<void>}}
 *   copied : clé de la dernière copie réussie, tant que son message est affiché
 */
export function useCopy() {
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (result === null) return undefined
    const timer = setTimeout(() => setResult(null), COPY_MESSAGE_MS)
    return () => clearTimeout(timer)
  }, [result])

  async function copy(key, text, targetId) {
    try {
      await navigator.clipboard.writeText(text)
      setResult({ key, ok: true })
    } catch {
      selectText(document.getElementById(targetId))
      setResult({ key, ok: false })
    }
  }

  let message = ''
  if (result?.ok) message = 'Copié dans le presse-papiers.'
  if (result && !result.ok) {
    message = 'Copie refusée par le navigateur\u00a0: le texte est sélectionné, copiez-le au clavier.'
  }
  return { copied: result?.ok ? result.key : null, message, copy }
}

function selectText(element) {
  if (!element) return
  const range = document.createRange()
  range.selectNodeContents(element)
  const selection = window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
}

/** Bouton Copier, avec une coche tant que la copie vient de réussir. */
export function CopyButton({ label, copied, onClick, className = 'btn btn-sm' }) {
  return (
    <button type="button" className={className} onClick={onClick}>
      {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
      {label}
    </button>
  )
}

/** Message de la dernière copie, lu par les lecteurs d'écran. */
export function CopyStatus({ message }) {
  return (
    <p role="status" className="copy-status">
      {message}
    </p>
  )
}

/**
 * Référence d'un résultat : l'identifiant de sa ligne dans la table inferences, à donner à l'équipe
 * technique pour retrouver la demande, et son bouton Copier. Le libellé est écrit à côté, par
 * l'écran, dans un bloc (div, dd) : le message de copie est un paragraphe. La commande psql qui
 * montre ces lignes est dans la visite guidée.
 * @param {object} props
 * @param {string|null} props.inferenceId
 */
export function Reference({ inferenceId }) {
  const id = useId()
  const { copied, message, copy } = useCopy()
  if (!isInferenceId(inferenceId)) {
    return <span className="muted">L’API n’a pas renvoyé de référence lisible.</span>
  }
  return (
    <div className="reference">
      <code id={id} className="reference-code">
        {inferenceId}
      </code>
      <CopyButton label="Copier" copied={copied === 'reference'} onClick={() => copy('reference', inferenceId, id)} />
      <CopyStatus message={message} />
    </div>
  )
}

/** À côté d'un verdict du mode simulé : il ne vient d'aucun modèle. */
export function SimulatedMark() {
  return <span className="simulated-mark">réponse simulée</span>
}

// Routes de l'API citées dans un message (« Lancez POST /train »), écrites en police de code.
const ROUTE = /((?:GET|POST) \/[a-z_]+)/

/**
 * Encadré d'erreur qui remplace un écran : un titre, le message de l'API ou de http.js affiché
 * tel quel, et les boutons pour repartir.
 * @param {object} props
 * @param {string} props.title
 * @param {string} props.message
 * @param {'danger'|'warning'} [props.tone]
 * @param {{label: string, message: string}[]} [props.details]  champs refusés hors du formulaire
 * @param {string} [props.advice]
 * @param {import('react').ReactNode} props.children  boutons
 * @param {boolean} [props.focus]
 */
export function ErrorPanel({ title, message, tone = 'danger', details = [], advice, children, focus }) {
  return (
    <section className="card error-panel rise" data-tone={tone} aria-label="Résultat de la demande">
      <span className="error-panel-icon">
        <WarningIcon size={30} />
      </span>
      <div className="error-panel-text">
        <ScreenTitle className="error-panel-title" focus={focus}>
          {title}
        </ScreenTitle>
        <p className="error-message" data-tone={tone} role="alert">
          {message.split(ROUTE).map((part, index) => (index % 2 === 1 ? <code key={index}>{part}</code> : part))}
        </p>
        {details.length > 0 && (
          <ul className="error-details">
            {details.map((detail) => (
              <li key={`${detail.label}-${detail.message}`}>
                <strong>{detail.label}</strong>&nbsp;: {detail.message}
              </li>
            ))}
          </ul>
        )}
        {advice && <p className="muted">{advice}</p>}
        <div className="error-actions">{children}</div>
      </div>
    </section>
  )
}
