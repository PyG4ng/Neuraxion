// État du système pour toute l'interface : GET /health au chargement, sur Actualiser, après un
// entraînement ou une erreur 503 (refresh), et toutes les 30 secondes quand la page est visible.
import { useCallback, useEffect, useRef, useState } from 'react'
import { getHealth } from './api.js'
import { CHECKING, healthFromError, readHealth } from './health.js'

/** Intervalle entre deux lectures automatiques de GET /health. */
export const HEALTH_POLL_MS = 30_000

/**
 * @returns {{health: import('./health.js').Health, checkedAt: Date|null, checking: boolean,
 *   refresh: () => Promise<import('./health.js').Health>}}
 */
export default function useHealth() {
  const [health, setHealth] = useState(CHECKING)
  const [checkedAt, setCheckedAt] = useState(null)
  const [checking, setChecking] = useState(true)
  // Seule la dernière lecture lancée met l'état à jour : une réponse lente ne remplace pas une
  // réponse plus récente.
  const lastRequest = useRef(0)

  const refresh = useCallback(async () => {
    const request = ++lastRequest.current
    setChecking(true)
    let next
    try {
      next = readHealth(await getHealth())
    } catch (error) {
      next = healthFromError(error)
    }
    if (request === lastRequest.current) {
      setHealth(next)
      setCheckedAt(new Date())
      setChecking(false)
    }
    return next
  }, [])

  useEffect(() => {
    refresh()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh()
    }, HEALTH_POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  return { health, checkedAt, checking, refresh }
}
