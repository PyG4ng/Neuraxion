// Réponse simulée de POST /predict, au format PredictResponse de docs/api.md.
//
// La probabilité est un calcul fictif, sans rapport avec le modèle du projet : il sert seulement
// à ce que les trois exemples donnent des réponses différentes (prudent et moyen accordés,
// risqué refusé). La décision suit la règle de l'API : refus si probabilité >= seuil.

// Modèle servi au chargement de la page, celui des écrans du kit de design. Un entraînement
// simulé le remplace (mock/train.js).
export const SIMULATED_MODEL = { name: 'credit-default', version: '3', decision_threshold: 0.31 }

/**
 * @param {object} payload  corps envoyé à POST /predict
 * @param {Date} [now]
 * @param {{name: string, version: string, decision_threshold: number}} [model]  modèle servi
 */
export function simulatedPrediction(payload, now = new Date(), model = SIMULATED_MODEL) {
  const amount = Number(payload.loan_amnt ?? 10000)
  const income = Math.max(Number(payload.annual_inc ?? 50000), 1)
  const dti = Number(payload.dti ?? 20)
  const score = -3 + 4 * (amount / income) + 0.04 * dti
  const probability = Math.round(10000 / (1 + Math.exp(-score))) / 10000
  return {
    inference_id: newInferenceId(),
    created_at: now.toISOString(),
    default_probability: probability,
    decision: probability >= model.decision_threshold ? 'reject' : 'approve',
    decision_threshold: model.decision_threshold,
    model_name: model.name,
    model_version: model.version,
  }
}

// crypto.randomUUID n'existe que sur une page sûre (https ou localhost).
export function newInferenceId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`
}
