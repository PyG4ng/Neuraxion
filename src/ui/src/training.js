// Espace Modèle : les préréglages du contrat de l'API, le contrôle de la clé avant l'envoi,
// et les textes du verdict de POST /train (TrainResponse, docs/api.md).
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { formatMetric, formatPercent } from './format.js'

/** Préréglages fixés par le contrat de l'API, dans l'ordre des cartes. */
export const PRESETS = [
  { id: 'default', description: 'Toute la période d’entraînement, avec la configuration finale du projet.' },
  { id: 'rapide', description: '50 000 prêts tirés au hasard, pour la démonstration.' },
  { id: 'faible', description: 'Une régression logistique sur deux variables, faite pour être refusée.' },
]

/** Préréglage choisi à l'arrivée dans l'espace Modèle, celui de la démonstration. */
export const DEFAULT_PRESET = 'rapide'

// Un en-tête HTTP envoyé par le navigateur ne peut contenir que des caractères sur un octet :
// au-delà, fetch échoue avant même d'appeler l'API. Les caractères de contrôle sont refusés aussi.
const HEADER_SAFE = /^[\x20-\x7e]+$/

/**
 * Contrôle la clé avant l'envoi. Une clé vide n'appelle pas l'API.
 * @returns {string|null}  message d'erreur, ou null si la clé peut partir
 */
export function checkTrainingKey(key) {
  if (typeof key !== 'string' || key.trim() === '') return 'champ obligatoire manquant'
  if (!HEADER_SAFE.test(key)) {
    return 'la clé ne peut contenir que des lettres sans accent, des chiffres, des espaces et des signes ASCII'
  }
  return null
}

// Libellés des métriques connues ; une autre garde son nom d'API.
const METRIC_LABELS = { roc_auc: 'ROC-AUC sur les prêts de 2014' }

/**
 * Verdict de l'entraînement, avec les phrases du kit de design. Le verdict vient de status, jamais
 * recalculé ; la pastille compare seulement la métrique au seuil de promotion.
 * @param {object} response  réponse 200 de POST /train, contrôlée par checkTraining (http.js)
 * @param {{name: string, version: string}|null} before  modèle en service au lancement
 * @param {{name: string, version: string}|null} after   modèle en service lu après la réponse
 */
export function trainingVerdict(response, before, after) {
  const promoted = response.status === 'promoted'
  const reached = response.metric_value >= response.promotion_threshold
  let sentence
  if (promoted) {
    // Le nom du modèle n'est pas dans la réponse : il est lu dans GET /health.
    const name = after?.version === response.model_version ? after.name : before?.name
    const served = name ? `${name}, version ${response.model_version}` : `La version ${response.model_version}`
    sentence = before ? `${served}, remplace la version ${before.version}.` : `${served} est maintenant en service.`
  } else {
    const current = after ?? before
    sentence = current
      ? `Le modèle en service reste ${current.name}, version ${current.version}.`
      : 'Aucun modèle n’est en service.'
  }
  return {
    promoted,
    title: promoted ? 'Modèle promu' : 'Modèle refusé',
    sentence,
    metricLabel: METRIC_LABELS[response.metric_name] ?? response.metric_name,
    metric: formatMetric(response.metric_value),
    reached,
    promotionThreshold: formatMetric(response.promotion_threshold),
    decisionThreshold: promoted ? formatPercent(response.decision_threshold) : null,
  }
}
