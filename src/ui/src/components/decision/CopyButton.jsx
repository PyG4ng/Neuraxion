// Bouton Copier, avec une coche tant que la copie vient de réussir (voir useCopy.js).
import { CheckIcon, CopyIcon } from '../icons.jsx'

export default function CopyButton({ label, copied, onClick, className = 'btn btn-sm' }) {
  return (
    <button type="button" className={className} onClick={onClick}>
      {copied ? <CheckIcon /> : <CopyIcon />}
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
