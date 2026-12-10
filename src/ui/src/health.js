// État du système, lu dans GET /health (docs/api.md, section « GET /health »), pour le voyant
// de la barre et ses bandeaux.
//
// Une réponse hors format donne « État inconnu », jamais « Tout va bien » : le voyant ne dit
// que ce que l'API a vraiment répondu.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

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
 * @property {'ok'|'no-model'|'no-database'|'unreachable'|'unknown'} state
 * @property {'ok'|'unavailable'|null} database   null si l'API n'a pas répondu dans le format
 * @property {{name: string, version: string, decision_threshold: number}|null} model
 */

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
