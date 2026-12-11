// Jauge de la décision (kit de design, jauge-exemple-*.svg). La géométrie est dans gauge.js.
// L'aiguille est dessinée sur sa valeur finale, puis tourne depuis 0 après la pose du tampon ;
// sous prefers-reduced-motion, elle est posée d'emblée sur sa valeur.
import { gaugeGeometry } from '../gauge.js'
import { COLORS, DRAWING_FONT } from '../theme/colors.js'

/**
 * @param {object} props
 * @param {number} props.probability    probabilité de défaut de l'API
 * @param {number} props.threshold      seuil de décision de l'API
 * @param {string} props.probabilityText  probabilité écrite (« 18,9 % »)
 * @param {string} props.thresholdText    seuil écrit (« 31 % »)
 * @param {boolean} props.approved      décision de l'API, qui colore la pointe de l'aiguille
 * @param {boolean} [props.animate]
 */
export default function Gauge({ probability, threshold, probabilityText, thresholdText, approved, animate = true }) {
  const g = gaugeGeometry(probability, threshold)
  const label =
    `Jauge : probabilité de défaut ${probabilityText}, seuil de décision ${thresholdText}` +
    (animate ? ` ; l’aiguille monte de 0 à ${probabilityText}` : '')
  return (
    <svg viewBox="0 0 320 192" role="img" aria-label={label} className="gauge">
      <path d={g.approveArc} fill="none" stroke={COLORS.approveZone} strokeWidth="22" />
      <path d={g.rejectArc} fill="none" stroke={COLORS.rejectZone} strokeWidth="22" />
      <line
        x1={g.tick.from.x}
        y1={g.tick.from.y}
        x2={g.tick.to.x}
        y2={g.tick.to.y}
        stroke={COLORS.ink}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <text
        x={g.label.x}
        y={g.label.y}
        textAnchor="middle"
        fontFamily={DRAWING_FONT}
        fontSize="13"
        fontWeight="700"
        fill={COLORS.ink}
      >
        {thresholdText}
      </text>
      <text x="42" y="182" textAnchor="middle" fontFamily={DRAWING_FONT} fontSize="12" fill={COLORS.text2}>
        0&#160;%
      </text>
      <text x="278" y="182" textAnchor="middle" fontFamily={DRAWING_FONT} fontSize="12" fill={COLORS.text2}>
        100&#160;%
      </text>
      <g className={animate ? 'gauge-needle' : undefined} style={{ '--needle-from': `${g.startAngle}deg` }}>
        <line
          x1="160"
          y1="160"
          x2={g.needle.x}
          y2={g.needle.y}
          stroke={COLORS.ink}
          strokeWidth="5"
          strokeLinecap="round"
        />
        <circle
          cx={g.dot.x}
          cy={g.dot.y}
          r="7"
          fill={approved ? COLORS.approve : COLORS.reject}
          stroke="#FFFFFF"
          strokeWidth="2.5"
        />
      </g>
      <circle cx="160" cy="160" r="11" fill={COLORS.ink} />
      <circle cx="160" cy="160" r="4" fill="#FFFFFF" />
    </svg>
  )
}
