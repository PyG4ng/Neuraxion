// Personnages des profils d'exemple (kit de design, inst_base.py : bust et avatar), avec une seule
// couleur de peau pour tous. Un profil que le kit ne connaît pas reçoit le personnage neutre.
import { useId } from 'react'
import { COLORS } from '../theme/colors.js'

/** Profils dessinés par le kit. Les autres reçoivent le personnage neutre. */
const DRAWN_PROFILES = ['prudent', 'moyen', 'risque']

/**
 * Personnage d'un profil de GET /schema : prudent, moyen, risque, neutre (profil inconnu),
 * ou vierge (dossier vierge, profile vaut null).
 * @param {string|null} profile
 */
export function personOf(profile) {
  if (profile === null || profile === undefined) return 'vierge'
  return DRAWN_PROFILES.includes(profile) ? profile : 'neutre'
}

/** Identifiant utilisable dans url(#...) : useId produit des caractères que CSS refuse. */
export function useSvgId(prefix) {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
}

/** Buste dans le repère des cartes de profil (280 × 128, tête centrée en 118, 60). */
export function Bust({ person }) {
  const neck = <rect x="111" y="76" width="14" height="18" fill={COLORS.skin} />
  const shoulders = 'M72 128C72 104 92 92 118 92C144 92 164 104 164 128Z'
  if (person === 'prudent') {
    return (
      <>
        <circle cx="118" cy="30" r="9" fill="#C3CAD6" />
        <ellipse cx="118" cy="54" rx="24" ry="23" fill="#C3CAD6" />
        {neck}
        <path d={shoulders} fill={COLORS.primary} />
        <path d="M109 93L118 110L127 93Z" fill="#FFFFFF" />
        <ellipse cx="118" cy="60" rx="20" ry="23" fill={COLORS.skin} />
        <path d="M98 58Q99 37 118 37Q137 37 138 58Q131 45 118 45Q105 45 98 58Z" fill="#C3CAD6" />
        <g fill="none" stroke={COLORS.ink} strokeWidth="1.8">
          <circle cx="110" cy="62" r="6" />
          <circle cx="126" cy="62" r="6" />
          <path d="M116 62h4" />
        </g>
      </>
    )
  }
  if (person === 'risque') {
    return (
      <>
        <g fill={COLORS.ink}>
          <circle cx="102" cy="46" r="13" />
          <circle cx="116" cy="36" r="14" />
          <circle cx="132" cy="37" r="13" />
          <circle cx="142" cy="50" r="11" />
          <circle cx="98" cy="60" r="9" />
          <circle cx="142" cy="62" r="9" />
        </g>
        {neck}
        <path d={shoulders} fill="#2B3A55" />
        <path d="M106 93Q118 102 130 93" fill="none" stroke="#45567A" strokeWidth="3" strokeLinecap="round" />
        <ellipse cx="118" cy="61" rx="20" ry="23" fill={COLORS.skin} />
        <path d="M99 52Q118 20 137 52Q128 45 118 46Q108 45 99 52Z" fill={COLORS.ink} />
      </>
    )
  }
  if (person === 'moyen') {
    return (
      <>
        {neck}
        <path d={shoulders} fill="#8FA6E8" />
        <path d="M104 94Q118 104 132 94" fill="none" stroke="#6F88D6" strokeWidth="3" strokeLinecap="round" />
        <ellipse cx="118" cy="60" rx="20" ry="23" fill={COLORS.skin} />
        <path d="M98 56Q97 36 118 36Q139 36 138 56Q133 44 118 45Q103 44 98 56Z" fill={COLORS.ink} />
        <path d="M99 62Q100 86 118 86Q136 86 137 62Q133 75 118 76Q103 75 99 62Z" fill={COLORS.ink} />
      </>
    )
  }
  // Personnage neutre : sans accessoire ni signe distinctif, en gris bleu.
  return (
    <>
      {neck}
      <path d={shoulders} fill="#9AA8C3" />
      <path d="M104 94Q118 103 132 94" fill="none" stroke="#7D8CA8" strokeWidth="3" strokeLinecap="round" />
      <ellipse cx="118" cy="60" rx="20" ry="23" fill={COLORS.skin} />
      <path d="M98 57Q97 36 118 36Q139 36 138 57Q133 45 118 46Q103 45 98 57Z" fill="#45567A" />
    </>
  )
}

/**
 * Portrait rond du dossier (en-tête de l'écran 2). label donne un nom au dessin, sinon il est
 * décoratif.
 */
export function Portrait({ person, size = 56, label }) {
  const clip = useSvgId('portrait')
  const aria = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true }
  if (person === 'vierge') {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" className="icon-fixed" {...aria}>
        <circle cx="32" cy="32" r="32" fill={COLORS.tint2} />
        <rect x="19" y="14" width="26" height="34" rx="4" fill="#FFFFFF" />
        <path d="M23 14H41Q45 14 45 18V21H19V18Q19 14 23 14Z" fill={COLORS.primary} />
        <g fill={COLORS.lineStrong}>
          <rect x="23" y="26" width="10" height="2.5" rx="1.25" />
          <rect x="23" y="35" width="13" height="2.5" rx="1.25" />
        </g>
        <g fill="none" stroke={COLORS.tint3} strokeWidth="1">
          <rect x="23" y="29.5" width="18" height="4" rx="1" />
          <rect x="23" y="38.5" width="18" height="4" rx="1" />
        </g>
        <circle cx="45" cy="46" r="8" fill={COLORS.primary} />
        <path d="M45 42v8M41 46h8" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className="icon-fixed" {...aria}>
      <defs>
        <clipPath id={clip}>
          <circle cx="32" cy="32" r="32" />
        </clipPath>
      </defs>
      <circle cx="32" cy="32" r="32" fill={COLORS.tint4} />
      <g clipPath={`url(#${clip})`}>
        <g transform="translate(32 40) scale(0.5) translate(-118 -76)">
          <Bust person={person} />
        </g>
      </g>
    </svg>
  )
}

/** Dessin de la carte d'un profil inconnu : le personnage neutre, sans accessoire. */
export function NeutralProfileDrawing({ label }) {
  return (
    <svg viewBox="0 0 280 128" preserveAspectRatio="xMidYMax slice" role="img" aria-label={label}>
      <rect width="280" height="128" fill={COLORS.surfaceSoft} />
      <circle cx="140" cy="80" r="52" fill="#E4E7F4" />
      <g transform="translate(22 0)">
        <Bust person="neutre" />
      </g>
    </svg>
  )
}
