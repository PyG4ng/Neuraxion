// Géométrie du graphique de la séance (partie Suivi) : une colonne par point, dans l'ordre
// d'arrivée ; chaque prédiction à la hauteur de sa probabilité de défaut, face au seuil de
// décision du modèle qui a répondu ; chaque entraînement comme un trait vertical.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

/** Boîte du dessin (viewBox du SVG) et zone du tracé à l'intérieur. */
export const CHART = { width: 1000, height: 300, left: 64, right: 980, top: 22, bottom: 246 }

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
 * Une colonne par point de la séance.
 * @param {object[]} entries  points de la séance (history.js)
 * @returns {{id: number, kind: string, x: number, from: number, to: number,
 *   pointY: number|null, thresholdY: number|null, approved: boolean|null, promoted: boolean|null}[]}
 *   from, to : bords de la colonne ; pointY : hauteur de la probabilité (prédiction) ;
 *   thresholdY : hauteur du seuil de décision en service à ce point, null s'il est inconnu
 */
export function chartColumns(entries) {
  const width = (CHART.right - CHART.left) / Math.max(entries.length, MIN_COLUMNS)
  return entries.map((entry, index) => {
    const from = round(CHART.left + index * width)
    const column = { id: entry.id, kind: entry.kind, x: round(from + width / 2), from, to: round(from + width) }
    if (entry.kind === 'prediction') {
      const { default_probability, decision_threshold, decision } = entry.prediction.response
      return {
        ...column,
        pointY: chartY(default_probability),
        thresholdY: chartY(decision_threshold),
        approved: decision === 'approve',
        promoted: null,
      }
    }
    const threshold = entry.after?.decision_threshold
    return {
      ...column,
      pointY: null,
      thresholdY: typeof threshold === 'number' ? chartY(threshold) : null,
      approved: null,
      promoted: entry.response.status === 'promoted',
    }
  })
}
