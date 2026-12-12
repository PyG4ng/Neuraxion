// Réponse simulée de POST /train, au format TrainResponse de docs/api.md.
//
// Les métriques sont celles que docs/api.md annonce pour chaque préréglage : default et rapide
// sont promus, faible est refusé. Le run MLflow est tiré au hasard : aucun run n'existe.

export const PROMOTION_THRESHOLD = 0.6502

// Durée simulée de chaque entraînement, pour voir l'écran d'attente.
export const SIMULATED_DURATION_MS = { default: 6000, rapide: 4000, faible: 3000 }

const RESULTS = {
  default: { metric_value: 0.669, decision_threshold: 0.62 },
  rapide: { metric_value: 0.66, decision_threshold: 0.62 },
  faible: { metric_value: 0.587, decision_threshold: 0.5 },
}

/**
 * Entraînement simulé d'un préréglage connu.
 * @param {'default'|'rapide'|'faible'} preset
 * @param {{name: string, version: string, decision_threshold: number}|null} served  modèle en service
 * @returns {{response: object, served: object|null}}  réponse de POST /train et modèle servi ensuite
 */
export function simulatedTraining(preset, served) {
  const { metric_value, decision_threshold } = RESULTS[preset]
  const promoted = metric_value >= PROMOTION_THRESHOLD
  const version = promoted ? String(Number(served?.version ?? 0) + 1) : null
  const response = {
    status: promoted ? 'promoted' : 'rejected',
    run_id: randomHex(32),
    metric_name: 'roc_auc',
    metric_value,
    promotion_threshold: PROMOTION_THRESHOLD,
    promoted,
    model_version: version,
    decision_threshold,
  }
  const next = promoted ? { name: served?.name ?? 'credit-default', version, decision_threshold } : served
  return { response, served: next }
}

function randomHex(length) {
  return Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join('')
}
