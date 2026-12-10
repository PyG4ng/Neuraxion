// Petites icônes du kit de design (dessins/icones), en composants. Toutes décoratives
// (aria-hidden) : le texte à côté dit la même chose. Chaque état a sa forme, pas seulement
// sa couleur : cercle plein, demi-cercle, croix, point d'interrogation, coche, octogone.
import { COLORS } from '../theme/colors.js'

const ROUND = { strokeLinecap: 'round', strokeLinejoin: 'round' }

export function Logo() {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill={COLORS.primary} />
      <path d="M10 22V10L22 22V10" fill="none" stroke="#FFFFFF" strokeWidth="2.6" {...ROUND} />
      <circle cx="22" cy="10" r="2.6" fill={COLORS.primary3} />
    </svg>
  )
}

export function ArrowRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <path d="M3 9h11M10 5l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" {...ROUND} />
    </svg>
  )
}

export function ArrowLeft() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <path d="M15 9H4M8 5 4 9l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" {...ROUND} />
    </svg>
  )
}

/** Chevron des boutons qui ouvrent un détail : vers le bas fermé, vers le haut ouvert. */
export function Chevron({ open }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d={open ? 'M2.5 7.5 6 4l3.5 3.5' : 'M2.5 4.5 6 8l3.5-3.5'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        {...ROUND}
      />
    </svg>
  )
}

export function CopyIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10.5 3.5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function RefreshIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M13 8a5 5 0 1 1-1.6-3.7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M13 2.5V5.5H10" fill="none" stroke="currentColor" strokeWidth="1.6" {...ROUND} />
    </svg>
  )
}

export function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3.5 8.4 6.6 11.4 12.6 4.8" fill="none" stroke="currentColor" strokeWidth="2" {...ROUND} />
    </svg>
  )
}

/** Coche blanche sur pastille, posée sur la tuile choisie. */
export function TileTick() {
  return (
    <span className="tile-tick" aria-hidden="true">
      <svg width="12" height="12" viewBox="0 0 14 14">
        <path d="M3 7.4 5.8 10 11 4.2" fill="none" stroke="#FFFFFF" strokeWidth="2.2" {...ROUND} />
      </svg>
    </span>
  )
}

/** Plus pour déplier, moins pour replier. */
/** Icône d'une tuile dont la valeur n'a pas de dessin dans le kit (contrat modifié) : une fiche. */
export function NeutralTileIcon() {
  return (
    <svg width="36" height="28" viewBox="0 0 44 34" aria-hidden="true">
      <rect x="10" y="4" width="24" height="26" rx="4" fill="#FFFFFF" stroke={COLORS.lineStrong} strokeWidth="1.4" />
      <path d="M15 12h14M15 17h14M15 22h9" stroke={COLORS.text2} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function FoldIcon({ open }) {
  return (
    <span className="fold-icon" aria-hidden="true">
      <svg width="12" height="12" viewBox="0 0 12 12">
        <path d={open ? 'M2 6h8' : 'M6 2v8M2 6h8'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </span>
  )
}

/** Rond plein avec un point d'exclamation : erreur sous un champ. */
export function FieldErrorIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" className="icon-fixed">
      <circle cx="8" cy="8" r="7" fill={COLORS.reject} />
      <path d="M8 4.3v4.6" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="8" cy="11.6" r="1.1" fill="#FFFFFF" />
    </svg>
  )
}

/** Triangle d'alerte des bandeaux. */
export function WarningIcon({ color, size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="icon-fixed">
      <path d="M12 2.5 22.5 21h-21z" fill="#FFFFFF" stroke={color} strokeWidth="2" strokeLinejoin="round" />
      <path d="M12 9v5.5" stroke={color} strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="12" cy="17.6" r="1.4" fill={color} />
    </svg>
  )
}

/** Fiole du mode simulé. */
export function SimulatedIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" className="icon-fixed">
      <path
        d="M6.5 2.5h5M7.5 2.5v4.2L3.2 14a1.6 1.6 0 0 0 1.4 2.4h8.8a1.6 1.6 0 0 0 1.4-2.4L10.5 6.7V2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        {...ROUND}
      />
      <path d="M5 11.5h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

/**
 * Forme du voyant d'état : cercle plein (tout va bien), demi-cercle (aucun modèle, base
 * indisponible), cercle barré d'une croix (API injoignable), cercle avec ? (état inconnu).
 * @param {{state: 'ok'|'no-model'|'no-database'|'unreachable'|'unknown'|'checking', size?: number}} props
 */
export function StatusIcon({ state, size = 14 }) {
  let inner
  if (state === 'ok') {
    inner = <circle cx="8" cy="8" r="6.5" fill={COLORS.approve} />
  } else if (state === 'no-model' || state === 'no-database') {
    inner = (
      <>
        <circle cx="8" cy="8" r="6" fill="#FFFFFF" stroke={COLORS.warning} strokeWidth="2" />
        <path d="M8 2a6 6 0 0 0 0 12z" fill={COLORS.warning} />
      </>
    )
  } else if (state === 'unreachable') {
    inner = (
      <>
        <circle cx="8" cy="8" r="6" fill="#FFFFFF" stroke={COLORS.reject} strokeWidth="2" />
        <path d="M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2" stroke={COLORS.reject} strokeWidth="2" strokeLinecap="round" />
      </>
    )
  } else {
    inner = (
      <>
        <circle cx="8" cy="8" r="6" fill="#FFFFFF" stroke={COLORS.text2} strokeWidth="2" />
        <text
          x="8"
          y="11.4"
          textAnchor="middle"
          fontFamily="Arial, sans-serif"
          fontSize="9.5"
          fontWeight="700"
          fill={COLORS.text2}
        >
          ?
        </text>
      </>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" className="icon-fixed">
      {inner}
    </svg>
  )
}

/**
 * Forme du verdict. Prêt : cercle coché (accordé), octogone barré (refusé). Modèle : carré
 * avec flèche montante (promu), carré barré (refusé), sans ressemblance avec le tampon des prêts.
 * @param {{kind: 'approved'|'rejected'|'promoted'|'model-rejected', size?: number}} props
 */
export function VerdictIcon({ kind, size = 52 }) {
  let inner
  if (kind === 'approved') {
    inner = (
      <>
        <circle cx="26" cy="26" r="23" fill={COLORS.approveBg} stroke={COLORS.approve} strokeWidth="4" />
        <path d="M15 27l8 8 15-17" fill="none" stroke={COLORS.approve} strokeWidth="4.5" {...ROUND} />
      </>
    )
  } else if (kind === 'rejected') {
    inner = (
      <>
        <polygon
          points="48.2,35.2 35.2,48.2 16.8,48.2 3.8,35.2 3.8,16.8 16.8,3.8 35.2,3.8 48.2,16.8"
          fill={COLORS.rejectBg}
          stroke={COLORS.reject}
          strokeWidth="4"
          strokeLinejoin="round"
        />
        <path d="M18 18l16 16M34 18 18 34" stroke={COLORS.reject} strokeWidth="4.5" strokeLinecap="round" />
      </>
    )
  } else if (kind === 'promoted') {
    inner = (
      <>
        <rect
          x="3"
          y="3"
          width="46"
          height="46"
          rx="10"
          fill={COLORS.approveBg}
          stroke={COLORS.approve}
          strokeWidth="4"
        />
        <path d="M26 38V15M16 25l10-10 10 10" fill="none" stroke={COLORS.approve} strokeWidth="4.5" {...ROUND} />
      </>
    )
  } else {
    inner = (
      <>
        <rect
          x="3"
          y="3"
          width="46"
          height="46"
          rx="10"
          fill={COLORS.lineLight}
          stroke={COLORS.neutral}
          strokeWidth="4"
        />
        <path d="M18 18l16 16M34 18 18 34" stroke={COLORS.neutral} strokeWidth="4.5" strokeLinecap="round" />
      </>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true" className="icon-fixed">
      {inner}
    </svg>
  )
}

/**
 * Marqueur d'un point de la frise : mêmes formes que les verdicts. Les entraînements sont des
 * losanges, pour ne pas les confondre avec les prêts.
 * @param {{kind: 'approved'|'rejected'|'promoted'|'model-rejected', size?: number}} props
 */
export function TimelineMarker({ kind, size = 46 }) {
  let inner
  if (kind === 'approved') {
    inner = (
      <>
        <circle cx="23" cy="23" r="20" fill="#FFFFFF" stroke={COLORS.approve} strokeWidth="3.5" />
        <path d="M13.5 23.5l6.5 6.5 12.5-14" fill="none" stroke={COLORS.approve} strokeWidth="4" {...ROUND} />
      </>
    )
  } else if (kind === 'rejected') {
    inner = (
      <>
        <polygon
          points="42.4,31.0 31.0,42.4 15.0,42.4 3.6,31.0 3.6,15.0 15.0,3.6 31.0,3.6 42.4,15.0"
          fill="#FFFFFF"
          stroke={COLORS.reject}
          strokeWidth="3.5"
          strokeLinejoin="round"
        />
        <path d="M16 16l14 14M30 16 16 30" stroke={COLORS.reject} strokeWidth="4" strokeLinecap="round" />
      </>
    )
  } else if (kind === 'promoted') {
    inner = (
      <>
        <rect x="9" y="9" width="28" height="28" rx="4" transform="rotate(45 23 23)" fill={COLORS.primary} />
        <path d="M23 31V15M16 22l7-7 7 7" fill="none" stroke="#FFFFFF" strokeWidth="3.6" {...ROUND} />
      </>
    )
  } else {
    inner = (
      <>
        <rect x="9" y="9" width="28" height="28" rx="4" transform="rotate(45 23 23)" fill={COLORS.neutral} />
        <path d="M17 17l12 12M29 17 17 29" stroke="#FFFFFF" strokeWidth="3.6" strokeLinecap="round" />
      </>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 46 46" aria-hidden="true" className="icon-fixed">
      {inner}
    </svg>
  )
}
