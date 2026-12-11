// État du système, lu dans GET /health (docs/api.md, section « GET /health »), pour le voyant
// de la barre et ses bandeaux.
//
// Une réponse hors format donne « État inconnu », jamais « Tout va bien » : le voyant ne dit
// que ce que l'API a vraiment répondu.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { formatPercent } from './format.js'

// Espace insécable avant les deux-points : « API : joignable » ne se coupe pas.
const NBSP = '\u00a0'

/** État affiché avant la première réponse de GET /health. */
export const CHECKING = Object.freeze({ state: 'checking', database: null, model: null })

/** États du voyant, avec leur mot. La forme de chaque état est dans StatusIcon (icons.jsx). */
export const HEALTH_LABELS = {
  checking: 'Vérification…',
  ok: 'Tout va bien',
  'no-model': 'Aucun modèle',
  'no-database': 'Base indisponible',
  unreachable: 'API injoignable',
  unknown: 'État inconnu',
}

// Même règle que ModelInfo (src/api/schemas.py) : un entier positif écrit en texte.
const MODEL_VERSION = /^[1-9][0-9]*$/

/**
 * @typedef {object} Health
 * @property {'checking'|'ok'|'no-model'|'no-database'|'unreachable'|'unknown'} state
 *   checking : aucune réponse encore, juste au chargement de la page
 * @property {'ok'|'unavailable'|null} database   null si l'API n'a pas répondu dans le format
 * @property {{name: string, version: string, decision_threshold: number}|null} model
 */

/** Textes des bandeaux sous la barre. Tout va bien et la vérification en cours n'en ont pas. */
export const BANNER_TEXTS = {
  'no-model': 'Aucun modèle validé n’est en service. Lancez un entraînement dans l’onglet Entraînement.',
  'no-database': `La base de données ne répond pas${NBSP}: les prédictions ne peuvent pas être enregistrées.`,
  unreachable: `Connexion à l’API perdue${NBSP}: aucune demande ni aucun entraînement ne peut partir pour l’instant.`,
  unknown: `Réponse inattendue de GET /health${NBSP}: l’état du système est inconnu.`,
}

/**
 * Lignes du détail du voyant (popover « État du système »), chacune avec la forme de son état.
 * Une partie que la réponse ne renseigne pas n'a pas de ligne : rien n'est supposé.
 * @param {Health} health
 * @returns {{rows: {state: string, text: string}[], threshold: string|null}}
 *   threshold : seuil de décision du modèle en service, déjà écrit en pourcentage
 */
export function statusRows(health) {
  const rows = []
  if (health.state === 'unreachable') rows.push({ state: 'unreachable', text: `API${NBSP}: injoignable` })
  else if (health.state === 'unknown') rows.push({ state: 'unknown', text: `API${NBSP}: réponse hors format` })
  else if (health.state !== 'checking') rows.push({ state: 'ok', text: `API${NBSP}: joignable` })
  if (health.database === 'ok') rows.push({ state: 'ok', text: `Base de données${NBSP}: disponible` })
  if (health.database === 'unavailable') {
    rows.push({ state: 'no-database', text: `Base de données${NBSP}: indisponible` })
  }
  if (health.model) {
    const { name, version } = health.model
    rows.push({ state: 'ok', text: `Modèle en service${NBSP}: ${name}, version ${version}` })
  } else if (health.database !== null) {
    rows.push({ state: 'no-model', text: `Modèle en service${NBSP}: aucun` })
  }
  const threshold = health.model ? formatPercent(health.model.decision_threshold) : null
  return { rows, threshold }
}

/**
 * Lit une réponse 200 de GET /health.
 * La base passe avant le modèle : sans base, aucune prédiction ne peut être enregistrée.
 * @returns {Health}
 */
export function readHealth(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return unknown()
  const { status, database, model } = body
  if (!['ok', 'degraded'].includes(status) || !['ok', 'unavailable'].includes(database)) return unknown()
  if (model !== null && !isModel(model)) return unknown()
  // status vaut ok seulement si la base répond et qu'un modèle est chargé (docs/api.md).
  if ((status === 'ok') !== (database === 'ok' && model !== null)) return unknown()
  const served = model === null ? null : { ...pick(model) }
  if (database === 'unavailable') return { state: 'no-database', database, model: served }
  if (served === null) return { state: 'no-model', database, model: null }
  return { state: 'ok', database, model: served }
}

/**
 * Modèle servi d'après une lecture de GET /health : l'objet du modèle, null si l'API dit
 * qu'aucun modèle n'est servi, undefined si l'API n'a pas répondu dans le format (injoignable ou
 * réponse inattendue) : on ne sait alors rien du modèle servi.
 * @param {Health} health
 * @returns {{name: string, version: string, decision_threshold: number}|null|undefined}
 */
export function servedModel(health) {
  return ['ok', 'no-model', 'no-database'].includes(health?.state) ? health.model : undefined
}

/**
 * État quand GET /health a échoué : API injoignable (aucune réponse, ou relais de Vite sans
 * réponse de l'API), sinon état inconnu.
 * @param {Error} error  ApiError de http.js, ou toute autre erreur
 * @returns {Health}
 */
export function healthFromError(error) {
  if (error?.code === 'API_UNREACHABLE') return { state: 'unreachable', database: null, model: null }
  return unknown()
}

function unknown() {
  return { state: 'unknown', database: null, model: null }
}

function isModel(model) {
  return (
    typeof model === 'object' &&
    !Array.isArray(model) &&
    typeof model.name === 'string' &&
    model.name !== '' &&
    typeof model.version === 'string' &&
    MODEL_VERSION.test(model.version) &&
    typeof model.decision_threshold === 'number' &&
    Number.isFinite(model.decision_threshold) &&
    model.decision_threshold >= 0 &&
    model.decision_threshold <= 1
  )
}

function pick({ name, version, decision_threshold }) {
  return { name, version, decision_threshold }
}
