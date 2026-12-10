// Copie dans le presse-papiers, avec le message qui la confirme. Si le navigateur refuse (page
// sans https hors localhost, permission refusée), le texte est sélectionné à l'écran pour être
// copié au clavier.
import { useEffect, useState } from 'react'

const MESSAGE_MS = 3000

/**
 * @returns {{copied: string|null, message: string, copy: (key: string, text: string, targetId: string) => void}}
 *   copied : clé de la dernière copie réussie, tant que son message est affiché
 */
export default function useCopy() {
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (result === null) return undefined
    const timer = setTimeout(() => setResult(null), MESSAGE_MS)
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
  if (result && !result.ok)
    message = 'Copie refusée par le navigateur : le texte est sélectionné, copiez-le au clavier.'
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
