// Géométrie du graphique de la séance (partie Suivi) : une colonne par demande, dans l'ordre
// d'arrivée, chacune à la hauteur de sa probabilité de défaut, face au seuil du modèle qui a
// répondu.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

/** Boîte du dessin (viewBox du SVG) et zone du tracé à l'intérieur. */
export const CHART = { width: 1000, height: 230, left: 64, right: 980, top: 18, bottom: 186 }

// En dessous de ce nombre de points, les colonnes gardent cette largeur : deux points ne
// s'étalent pas sur tout le graphique.
const MIN_COLUMNS = 8

const round = (value) => Math.round(value * 10) / 10

/** Hauteur d'une part entre 0 et 1 : 0 en bas du tracé, 1 en haut. */
export function chartY(fraction) {
  const clamped = Math.min(1, Math.max(0, fraction))
  return round(CHART.bottom - clamped * (CHART.bottom - CHART.top))
}

/**
 * Une colonne par demande de la séance.
 * @param {import('./history.js').PredictionEntry[]} entries  demandes de la séance
 * @returns {{id: number, x: number, from: number, to: number, pointY: number, thresholdY: number,
 *   approved: boolean}[]}
 *   from, to : bords de la colonne ; pointY : hauteur de la probabilité ; thresholdY : hauteur du
 *   seuil du modèle qui a répondu
 */
export function chartColumns(entries) {
  const width = (CHART.right - CHART.left) / Math.max(entries.length, MIN_COLUMNS)
  return entries.map((entry, index) => {
    const from = round(CHART.left + index * width)
    const { default_probability, decision_threshold, decision } = entry.prediction.response
    return {
      id: entry.id,
      x: round(from + width / 2),
      from,
      to: round(from + width),
      pointY: chartY(default_probability),
      thresholdY: chartY(decision_threshold),
      approved: decision === 'approve',
    }
  })
}
