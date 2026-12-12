// Points de la séance : les prédictions, que le Suivi de l'agent reprend, et les entraînements,
// que l'Espace technique reprend. Gardé seulement dans l'état de la page : rien dans le stockage
// du navigateur, tout disparaît au rechargement.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { explainDecision } from './explain.js'
import { FEEDBACK_WORDS } from './feedback.js'
import { readDate } from './format.js'
import { exampleLabel } from './schema.js'

/**
 * @typedef {object} PredictionEntry
 * @property {'prediction'} kind
 * @property {number} id
 * @property {Date} at   heure de la ligne en base (created_at), sinon heure d'envoi
 * @property {import('./components/decision/Decision.jsx').Prediction} prediction
 *
 * @typedef {object} TrainingEntry
 * @property {'training'} kind
 * @property {number} id
 * @property {Date} at   heure de la réponse
 * @property {string|null|undefined} version  version en service après l'entraînement, relue dans
 *   GET /health après la réponse : null s'il n'y en a aucune, undefined si elle n'a pas pu être
 *   relue (une promotion n'est pas toujours servie, voir trainingVerdict)
 * @property {string} preset
 * @property {object} response  réponse 200 de POST /train
 * @property {object|null} before
 * @property {object|null|undefined} after  undefined si GET /health n'a pas répondu
 */

/** Point d'une prédiction reçue. */
export function predictionEntry(id, prediction) {
  const { response, sentAt } = prediction
  return {
    kind: 'prediction',
    id,
    at: readDate(response.created_at) ?? sentAt,
    prediction,
  }
}

/**
 * Point d'un entraînement terminé. before et after : modèle en service lu avant et après
 * (after vaut undefined si GET /health n'a pas répondu, voir servedModel dans health.js).
 */
export function trainingEntry(id, { preset, response, before, after, finishedAt }) {
  const version = after === undefined ? undefined : (after?.version ?? null)
  return { kind: 'training', id, at: finishedAt, version, preset, response, before, after }
}

/**
 * Ce que montre une demande dans le journal du Suivi : marqueur, titre, ligne, avis.
 * @param {PredictionEntry} entry
 * @param {{feedback: 'agree'|'disagree', comment: string|null}} [feedback]  avis enregistré
 */
export function pointSummary(entry, feedback) {
  const decision = explainDecision(entry.prediction.response)
  return {
    marker: decision.approved ? 'approved' : 'rejected',
    title: fileTitle(entry.prediction.profile),
    line: `${decision.approved ? 'risque faible' : 'risque élevé'} · ${decision.probability}`,
    feedback: feedback ? `avis\u00a0: ${FEEDBACK_WORDS[feedback.feedback]}` : null,
  }
}

/**
 * Détail de la demande choisie dans le Suivi : chaque valeur à part, l'écran met les libellés.
 * @param {PredictionEntry} entry
 * @param {{feedback: 'agree'|'disagree', comment: string|null}} [feedback]  avis enregistré
 * @returns {{approved: boolean, file: string, level: string, probability: string,
 *   threshold: string, reference: string|null, feedback: string}}
 */
export function pointDetail(entry, feedback) {
  const { response, profile } = entry.prediction
  const decision = explainDecision(response)
  return {
    approved: decision.approved,
    file: fileTitle(profile),
    level: decision.title,
    probability: decision.probability,
    threshold: decision.threshold,
    reference: decision.inferenceId,
    feedback: feedbackText(feedback),
  }
}

// Avis enregistré, tel que le détail l'écrit : « D’accord », « Pas d’accord, avec un
// commentaire », « Aucun ». Le commentaire lui-même n'est pas recopié.
function feedbackText(feedback) {
  if (!feedback) return 'Aucun'
  const word = FEEDBACK_WORDS[feedback.feedback]
  return word.charAt(0).toUpperCase() + word.slice(1) + (feedback.comment ? ', avec un commentaire' : '')
}

function fileTitle(profile) {
  return profile === null ? 'Nouveau dossier' : exampleLabel(profile)
}
