// Bandeau sous la barre, sur tous les onglets, pour tout état autre que Tout va bien (écran D2).
import { COLORS } from '../../theme/colors.js'
import { BANNER_TEXTS } from '../../health.js'
import { WarningIcon } from '../icons.jsx'

const ICON_COLORS = {
  'no-model': COLORS.warning,
  'no-database': COLORS.warning,
  unreachable: COLORS.reject,
  unknown: COLORS.text2,
}

/**
 * @param {object} props
 * @param {import('../../health.js').Health} props.health
 * @param {boolean} props.checking
 * @param {() => void} props.onRefresh
 * @param {() => void} props.onOpenTraining  ouvre l'onglet Entraînement
 */
export default function StatusBanner({ health, checking, onRefresh, onOpenTraining }) {
  const text = BANNER_TEXTS[health.state]
  return (
    <div role="status" className="status-banner-slot">
      {text && (
        <div className="status-banner" data-state={health.state}>
          <WarningIcon color={ICON_COLORS[health.state]} />
          <span className="status-banner-text">{text}</span>
          {health.state === 'no-model' ? (
            <button type="button" className="btn btn-sm" onClick={onOpenTraining}>
              Ouvrir l’onglet Entraînement
            </button>
          ) : (
            <button type="button" className="btn btn-sm" onClick={onRefresh} disabled={checking}>
              Actualiser
            </button>
          )}
        </div>
      )}
    </div>
  )
}
