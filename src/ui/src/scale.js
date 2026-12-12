// La règle du thème Seuil : une valeur et un seuil placés sur une ligne graduée. Elle sert à la
// décision (probabilité de défaut, de 0 à 100 %) et au verdict d'un entraînement (ROC-AUC, de 0,5 à 1).
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

const NBSP = ' '
// Assez pour ne jamais écrire « 0 point » quand la valeur et le seuil diffèrent.
const MAX_MARGIN_DIGITS = 4
// Deux décimales, comme la probabilité de défaut (explain.js).
const MARGIN_DIGITS = 2

/**
 * Place d'une valeur sur la règle, en pourcentage de sa largeur. Une valeur hors de la règle
 * est ramenée à son bord.
 */
export function scalePosition(value, min = 0, max = 1) {
  const fraction = (value - min) / (max - min)
  return Math.round(Math.min(1, Math.max(0, fraction)) * 10000) / 100
}

/**
 * Graduations régulières de la règle, bords compris.
 * @returns {{at: number, value: number}[]}  at : place en pourcentage de la largeur
 */
export function scaleTicks(min, max, count) {
  return Array.from({ length: count + 1 }, (_, index) => {
    const value = min + ((max - min) * index) / count
    return { at: scalePosition(value, min, max), value }
  })
}

/**
 * Écart entre la probabilité de défaut et le seuil de décision, en points de pourcentage :
 * « 28,90 points sous la limite ». Le côté suit la règle de l'API : au seuil, la demande est refusée.
 * @returns {{below: boolean, text: string}}
 */
export function marginToThreshold(probability, threshold) {
  const below = probability < threshold
  if (probability === threshold) return { below, text: 'exactement à la limite' }
  const gap = Math.abs(threshold - probability) * 100
  let digits = MARGIN_DIGITS
  while (digits < MAX_MARGIN_DIGITS && Number(gap.toFixed(digits)) === 0) digits += 1
  const side = below ? 'sous la limite' : 'au-dessus de la limite'
  // Écart trop petit pour s'écrire : il n'est jamais affiché comme nul.
  if (Number(gap.toFixed(digits)) === 0) return { below, text: `moins de 0,0001${NBSP}point ${side}` }
  const amount = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: MARGIN_DIGITS,
    maximumFractionDigits: digits,
  }).format(gap)
  const unit = Number(gap.toFixed(digits)) < 2 ? 'point' : 'points'
  return { below, text: `${amount}${NBSP}${unit} ${side}` }
}

/** Fin de course douce : la valeur ralentit en approchant de sa place. progress de 0 à 1. */
export function easeOut(progress) {
  const clamped = Math.min(1, Math.max(0, progress))
  return 1 - (1 - clamped) ** 4
}
