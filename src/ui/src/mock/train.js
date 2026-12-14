// Réponse simulée de POST /train, au format TrainResponse de docs/api.md.
//
// Les métriques sont celles que docs/api.md annonce pour chaque préréglage, et la règle est celle
// de l'API : le seuil, puis le modèle en service à battre strictement. Le modèle simulé en service
// au chargement a la métrique de default, comme celui que l'application entraîne à son démarrage :
// les trois préréglages sont donc refusés, comme l'annoncent leurs cartes. Le run MLflow est tiré
// au hasard : aucun run n'existe.

export const PROMOTION_THRESHOLD = 0.6502

// Durée simulée de chaque entraînement, pour voir l'écran d'attente.
export const SIMULATED_DURATION_MS = { default: 6000, rapide: 4000, faible: 3000 }

const RESULTS = {
  default: { metric_value: 0.669, decision_threshold: 0.62 },
  rapide: { metric_value: 0.66, decision_threshold: 0.62 },
  faible: { metric_value: 0.587, decision_threshold: 0.5 },
}

/** ROC-AUC du modèle simulé en service au chargement (mock/predict.js) : celle de default. */
export const SIMULATED_MODEL_METRIC = RESULTS.default.metric_value

/**
 * Entraînement simulé d'un préréglage connu.
 * @param {'default'|'rapide'|'faible'} preset
 * @param {{name: string, version: string, decision_threshold: number}|null} served  modèle en service
 * @param {number|null} servedMetric  sa ROC-AUC, null si elle est inconnue : seul le seuil décide
 * @returns {{response: object, served: object|null, servedMetric: number|null}}  réponse de
 *   POST /train, puis modèle servi ensuite et sa ROC-AUC
 */
export function simulatedTraining(preset, served, servedMetric = null) {
  const { metric_value, decision_threshold } = RESULTS[preset]
  const champion = served ? servedMetric : null
  const promoted = metric_value >= PROMOTION_THRESHOLD && (champion === null || metric_value > champion)
  const version = promoted ? String(Number(served?.version ?? 0) + 1) : null
  const response = {
    status: promoted ? 'promoted' : 'rejected',
    run_id: randomHex(32),
    metric_name: 'roc_auc',
    metric_value,
    promotion_threshold: PROMOTION_THRESHOLD,
    champion_metric_value: champion,
    promoted,
    model_version: version,
    decision_threshold,
  }
  if (!promoted) return { response, served, servedMetric }
  const next = { name: served?.name ?? 'credit-default', version, decision_threshold }
  return { response, served: next, servedMetric: metric_value }
}

function randomHex(length) {
  return Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join('')
}
