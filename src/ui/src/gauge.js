// Géométrie de la jauge de la décision (kit de design, LISEZMOI.md, « Jauge »).
//
// Repère : boîte de 320 × 192, centre (160, 160), rayon 118. Une probabilité p entre 0 et 1 se
// place au point (160 − 118·cos(π·p), 160 − 118·sin(π·p)) : 0 à gauche, 0,5 en haut, 1 à droite.
// Le seuil vient du modèle servi : la jauge le place n'importe où entre 0 et 1.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

export const CENTER = 160
export const RADIUS = 118

// Trait du seuil, du rayon 98 au rayon 136, libellé au rayon 152 ; aiguille jusqu'au rayon 92.
const TICK_INNER = RADIUS - 20
const TICK_OUTER = RADIUS + 18
const LABEL_RADIUS = RADIUS + 34
const NEEDLE_RADIUS = RADIUS - 26
// Le libellé du seuil reste dans la boîte, même pour un seuil de 0 ou de 1.
const LABEL_MARGIN = 22

const round = (value) => Math.round(value * 10) / 10

function clamp(fraction) {
  return Math.min(1, Math.max(0, fraction))
}

/** Point de la jauge pour une fraction entre 0 et 1, au rayon donné. */
export function gaugePoint(fraction, radius = RADIUS) {
  const angle = Math.PI * clamp(fraction)
  return { x: round(CENTER - radius * Math.cos(angle)), y: round(CENTER - radius * Math.sin(angle)) }
}

/** Arc de la jauge entre deux fractions, dans le sens des aiguilles d'une montre. */
export function gaugeArc(from, to, radius = RADIUS) {
  const start = gaugePoint(from, radius)
  const end = gaugePoint(to, radius)
  return `M${start.x} ${start.y}A${radius} ${radius} 0 0 1 ${end.x} ${end.y}`
}

/**
 * Tout ce qu'il faut pour dessiner la jauge d'une décision.
 * @param {number} probability  probabilité de défaut renvoyée par l'API
 * @param {number} threshold    seuil de décision renvoyé par l'API
 */
export function gaugeGeometry(probability, threshold) {
  const label = gaugePoint(threshold, LABEL_RADIUS)
  return {
    // Zone verte de 0 au seuil, zone rouge du seuil à 1.
    approveArc: gaugeArc(0, threshold),
    rejectArc: gaugeArc(threshold, 1),
    tick: { from: gaugePoint(threshold, TICK_INNER), to: gaugePoint(threshold, TICK_OUTER) },
    label: {
      x: Math.min(2 * CENTER - LABEL_MARGIN, Math.max(LABEL_MARGIN, label.x)),
      y: round(label.y + 4),
    },
    needle: gaugePoint(probability, NEEDLE_RADIUS),
    dot: gaugePoint(probability, RADIUS),
    // L'aiguille est dessinée sur sa valeur finale, puis animée depuis 0 par une rotation.
    startAngle: round(-180 * clamp(probability)),
  }
}
