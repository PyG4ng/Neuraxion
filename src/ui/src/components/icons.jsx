// Pictogrammes au trait, d'une seule couleur (celle du texte autour). Chacun porte un sens :
// direction, état, action. Tous sont cachés des lecteurs d'écran, le texte voisin dit la même chose.

function Icon({ size = 18, children, ...rest }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  )
}

export function ArrowRight(props) {
  return (
    <Icon {...props}>
      <path d="M4 12h15M13 6l6 6-6 6" />
    </Icon>
  )
}

export function ArrowLeft(props) {
  return (
    <Icon {...props}>
      <path d="M20 12H5M11 6l-6 6 6 6" />
    </Icon>
  )
}

export function CheckIcon(props) {
  return (
    <Icon {...props}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  )
}

export function CrossIcon(props) {
  return (
    <Icon {...props}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Icon>
  )
}

export function CopyIcon(props) {
  return (
    <Icon {...props}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </Icon>
  )
}

export function RefreshIcon(props) {
  return (
    <Icon {...props}>
      <path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" />
    </Icon>
  )
}

/** Cadenas : une clé est demandée (Espace technique, pour lancer un entraînement). */
export function LockIcon(props) {
  return (
    <Icon {...props}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Icon>
  )
}

/** Cercle coché : le risque de défaut est faible, ou le modèle est promu. */
export function CheckCircleIcon(props) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.3l2.8 2.8L16.2 9.6" />
    </Icon>
  )
}

export function WarningIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 4l9 16H3zM12 10v4.5M12 17.5v.01" />
    </Icon>
  )
}

export function Chevron({ open = false, ...props }) {
  return (
    <Icon {...props} style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 0.2s' }}>
      <path d="M6 9l6 6 6-6" />
    </Icon>
  )
}

export function SunIcon(props) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" />
    </Icon>
  )
}

export function MoonIcon(props) {
  return (
    <Icon {...props}>
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
    </Icon>
  )
}

export function PlayIcon(props) {
  return (
    <Icon {...props}>
      <path d="M7 5l12 7-12 7z" />
    </Icon>
  )
}

export function ExternalIcon(props) {
  return (
    <Icon {...props}>
      <path d="M14 5h5v5M19 5l-8 8M11 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-5" />
    </Icon>
  )
}

/** Pictogramme d'un état du système (voyant) : une forme par état, pas seulement une couleur. */
export function StatusIcon({ state, size = 14 }) {
  if (state === 'ok') return <CheckIcon size={size} />
  if (state === 'checking') return <RefreshIcon size={size} />
  if (state === 'unreachable') return <CrossIcon size={size} />
  return <WarningIcon size={size} />
}
