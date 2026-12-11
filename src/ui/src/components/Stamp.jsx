// Tampon de la décision (kit de design, tampon-accorde.svg et tampon-refuse.svg, inst_draw.py).
// Le mot, la couleur et la forme suivent la décision de l'API. L'outil descend, appuie, puis
// remonte ; la marque apparaît pendant l'appui. Le portrait sur le dossier est celui du profil.
import { COLORS, DRAWING_FONT } from '../theme/colors.js'
import { Bust, useSvgId } from './Person.jsx'

/** Coche dans un cercle (accordé) ou croix dans un cercle (refusé), au début de la marque. */
function MarkGlyph({ approved, color }) {
  return (
    <>
      <circle cx="146" cy="160" r="11" fill="none" stroke={color} strokeWidth="3" />
      {approved ? (
        <path
          d="M140.5 160.5l4 4 7.5-8.5"
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <path d="M141 155l10 10M151 155l-10 10" stroke={color} strokeWidth="3" strokeLinecap="round" />
      )}
    </>
  )
}

/**
 * @param {object} props
 * @param {boolean} props.approved   décision de l'API
 * @param {string} props.person      personnage du profil (personOf, Person.jsx)
 * @param {string} props.fileName    dossier, pour le texte de remplacement (« le dossier Moyen »)
 * @param {boolean} [props.animate]
 */
export default function Stamp({ approved, person, fileName, animate = true }) {
  const shadow = useSvgId('tampon-ombre')
  const avatar = useSvgId('tampon-portrait')
  const color = approved ? COLORS.approve : COLORS.reject
  const word = approved ? 'ACCORDÉ' : 'REFUSÉ'
  const label = `${animate ? 'Animation : le tampon' : 'Le tampon'} « ${approved ? 'Accordé' : 'Refusé'} » ${
    animate ? 'se pose' : 'posé'
  } sur ${fileName}`
  return (
    <svg viewBox="0 0 380 260" role="img" aria-label={label} className="stamp">
      <defs>
        <filter id={shadow} x="-10%" y="-10%" width="120%" height="130%">
          <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor={COLORS.ink} floodOpacity="0.12" />
        </filter>
        <clipPath id={avatar}>
          <circle cx="122" cy="108" r="20" />
        </clipPath>
      </defs>
      <rect width="380" height="260" rx="14" fill={COLORS.surfaceSoft} />
      <circle cx="190" cy="300" r="210" fill={COLORS.tint4} />
      <rect x="16" y="222" width="348" height="10" rx="3" fill={COLORS.desk} />
      <g transform="rotate(-4 190 150)">
        <path
          d="M86 96H140L150 86H196L206 96H294Q302 96 302 104V212Q302 220 294 220H86Q78 220 78 212V104Q78 96 86 96Z"
          fill={COLORS.primary2}
        />
        <rect x="92" y="78" width="196" height="132" rx="5" fill="#FFFFFF" filter={`url(#${shadow})`} />
        <circle cx="122" cy="108" r="20" fill={COLORS.tint4} />
        {person === 'vierge' ? (
          <path d="M122 98v20M112 108h20" stroke={COLORS.primary} strokeWidth="3" strokeLinecap="round" />
        ) : (
          <g clipPath={`url(#${avatar})`}>
            <g transform="translate(122 113) scale(0.3) translate(-118 -76)">
              <Bust person={person} />
            </g>
          </g>
        )}
        <rect x="152" y="96" width="96" height="7" rx="3.5" fill={COLORS.tint3} />
        <rect x="152" y="112" width="64" height="6" rx="3" fill={COLORS.tint2} />
        <g fill={COLORS.tint2}>
          <rect x="106" y="142" width="166" height="6" rx="3" />
          <rect x="106" y="156" width="140" height="6" rx="3" />
          <rect x="106" y="170" width="154" height="6" rx="3" />
          <rect x="106" y="184" width="110" height="6" rx="3" />
        </g>
      </g>
      <g transform="rotate(-10 200 160)">
        <g className={animate ? 'stamp-mark' : undefined}>
          <rect
            x="128"
            y="136"
            width="146"
            height="48"
            rx="8"
            fill="#FFFFFF"
            fillOpacity="0.6"
            stroke={color}
            strokeWidth="4"
          />
          <MarkGlyph approved={approved} color={color} />
          <text
            x="163"
            y="167.5"
            fontFamily={DRAWING_FONT}
            fontWeight="800"
            fontSize="20"
            letterSpacing="2"
            fill={color}
          >
            {word}
          </text>
        </g>
      </g>
      <g className={animate ? 'stamp-tool' : undefined}>
        <rect x="266" y="68" width="60" height="8" rx="2" fill={color} />
        <rect x="260" y="50" width="72" height="20" rx="5" fill={COLORS.primary} />
        <rect x="267" y="55" width="30" height="4" rx="2" fill={COLORS.primary3} opacity="0.8" />
        <rect x="289" y="28" width="14" height="24" rx="3" fill={COLORS.ink} />
        <ellipse cx="296" cy="24" rx="18" ry="12" fill={COLORS.ink} />
        <ellipse cx="289" cy="19" rx="6" ry="3" fill="#3B4A66" />
      </g>
    </svg>
  )
}

/** Petit tampon du détail d'une prédiction, dans l'historique (petit-tampon-refuse.svg). */
export function SmallStamp({ approved, fileName }) {
  const color = approved ? COLORS.approve : COLORS.reject
  return (
    <svg
      viewBox="0 0 160 96"
      role="img"
      aria-label={`Petit tampon « ${approved ? 'Accordé' : 'Refusé'} » sur ${fileName}`}
      className="small-stamp"
    >
      <rect width="160" height="96" rx="10" fill={COLORS.surfaceSoft} />
      <rect x="34" y="10" width="92" height="80" rx="4" fill="#FFFFFF" stroke={COLORS.tint3} />
      <g fill={COLORS.tint2}>
        <rect x="44" y="22" width="44" height="5" rx="2.5" />
        <rect x="44" y="34" width="70" height="4" rx="2" />
        <rect x="44" y="44" width="60" height="4" rx="2" />
        <rect x="44" y="70" width="52" height="4" rx="2" />
      </g>
      <g transform="rotate(-10 80 58)">
        <rect
          x="38"
          y="44"
          width="84"
          height="28"
          rx="5"
          fill="#FFFFFF"
          fillOpacity="0.7"
          stroke={color}
          strokeWidth="3"
        />
        <text
          x="80"
          y="63"
          textAnchor="middle"
          fontFamily={DRAWING_FONT}
          fontWeight="800"
          fontSize="12.5"
          letterSpacing="1.5"
          fill={color}
        >
          {approved ? 'ACCORDÉ' : 'REFUSÉ'}
        </text>
      </g>
    </svg>
  )
}
