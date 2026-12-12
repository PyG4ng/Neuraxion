// La règle du thème Seuil : une valeur et un seuil placés sur une ligne graduée. Elle sert à la
// décision (probabilité de défaut, de 0 à 100 %) et au verdict d'un entraînement (ROC-AUC, de 0,5 à 1).
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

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

/** Fin de course douce : la valeur ralentit en approchant de sa place. progress de 0 à 1. */
export function easeOut(progress) {
  const clamped = Math.min(1, Math.max(0, progress))
  return 1 - (1 - clamped) ** 4
}
