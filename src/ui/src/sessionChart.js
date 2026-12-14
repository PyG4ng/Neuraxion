// Géométrie du graphique de la séance (partie Suivi) : une colonne par point, dans l'ordre
// d'arrivée ; chaque prédiction à la hauteur de sa probabilité de défaut, face au seuil de
// décision du modèle qui a répondu ; chaque entraînement comme un trait vertical, avec le repère
// « version 2 en service » quand il change le modèle qui répond aux demandes. Deux repères qui se
// toucheraient sont écrits sur deux rangées.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { servedPromotion } from './training.js'

/** Boîte du dessin (viewBox du SVG) et zone du tracé à l'intérieur. */
export const CHART = { width: 1000, height: 300, left: 64, right: 980, top: 22, bottom: 246 }

// En dessous de ce nombre de points, les colonnes gardent cette largeur : deux points ne
// s'étalent pas sur tout le graphique.
const MIN_COLUMNS = 8

const round = (value) => Math.round(value * 10) / 10

// Repère de version, écrit à LABEL_GAP du losange en texte de 13 unités (.chart-version,
// history.css). Sa largeur ne se mesure pas ici, hors du navigateur : elle est estimée à
// LABEL_CHAR unités par caractère, un peu plus que la largeur mesurée dans Chrome (6 unités).
const LABEL_GAP = 14
const LABEL_CHAR = 6.5
// Demi-largeur d'un losange (carré de 14 tourné de 45°), et écart minimal entre deux repères.
const MARK_HALF = 10
const LABEL_PAD = 8
// Rangées des repères : la première sur la ligne des 100 %, à côté des losanges, les autres
// juste dessous.
const LABEL_LANES = 4
const LANE_STEP = 18

/** Hauteur d'une part entre 0 et 1 : 0 en bas du tracé, 1 en haut. */
export function chartY(fraction) {
  const clamped = Math.min(1, Math.max(0, fraction))
  return round(CHART.bottom - clamped * (CHART.bottom - CHART.top))
}

/**
 * Une colonne par point de la séance.
 * @param {object[]} entries  points de la séance (history.js)
 * @returns {{id: number, kind: string, x: number, from: number, to: number,
 *   pointY: number|null, thresholdY: number|null, approved: boolean|null, promoted: boolean|null,
 *   served: {version: string, text: string, x: number, y: number, anchor: 'start'|'end'}|null}[]}
 *   from, to : bords de la colonne ; pointY : hauteur de la probabilité (prédiction) ;
 *   thresholdY : hauteur du seuil de décision en service à ce point, null s'il est inconnu ;
 *   served : repère de version d'un entraînement promu dont la version répond bien aux demandes
 *   (relue dans GET /health après la réponse), écrit du côté du losange où il a la place, dans
 *   la rangée que lui donne placeLabels
 */
export function chartColumns(entries) {
  const width = (CHART.right - CHART.left) / Math.max(entries.length, MIN_COLUMNS)
  const columns = entries.map((entry, index) => {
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
        served: null,
      }
    }
    const threshold = entry.after?.decision_threshold
    // Une promotion n'est pas toujours servie : le repère ne dit « en service » que si GET /health,
    // relu après la réponse, sert bien la version promue.
    const version = servedPromotion(entry.response, entry.after)
    const left = column.x <= (CHART.left + CHART.right) / 2
    return {
      ...column,
      pointY: null,
      thresholdY: typeof threshold === 'number' ? chartY(threshold) : null,
      approved: null,
      promoted: entry.response.status === 'promoted',
      served:
        version === null
          ? null
          : {
              version,
              text: `version ${version} en service`,
              x: left ? column.x + LABEL_GAP : column.x - LABEL_GAP,
              anchor: left ? 'start' : 'end',
            },
    }
  })
  return placeLabels(columns)
}

// Range les repères de gauche à droite. Chacun va dans la première rangée où il ne touche aucun
// autre repère et, dans la première rangée (celle des losanges), aucun losange. Le sien est
// toujours libre : LABEL_GAP dépasse MARK_HALF. Si aucune rangée n'est libre, il va dans la
// dernière.
function placeLabels(columns) {
  const marks = columns.filter((column) => column.kind === 'training').map((column) => column.x)
  const lanes = Array.from({ length: LABEL_LANES }, () => [])
  return columns.map((column) => {
    if (column.served === null) return column
    const span = labelSpan(column.served)
    const apart = (other) => span.end + LABEL_PAD <= other.start || other.end + LABEL_PAD <= span.start
    const clearOfMarks = marks.every((x) => x + MARK_HALF <= span.start || span.end <= x - MARK_HALF)
    let lane = lanes.findIndex((placed, index) => placed.every(apart) && (index > 0 || clearOfMarks))
    if (lane === -1) lane = LABEL_LANES - 1
    lanes[lane].push(span)
    return { ...column, served: { ...column.served, y: CHART.top + 5 + lane * LANE_STEP } }
  })
}

// Étendue estimée d'un repère sur l'axe horizontal.
function labelSpan({ text, x, anchor }) {
  const width = text.length * LABEL_CHAR
  return anchor === 'start' ? { start: x, end: x + width } : { start: x - width, end: x }
}
