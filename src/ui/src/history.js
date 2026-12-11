// Historique de la séance (onglet Historique) : les prédictions et les entraînements, dans l'ordre,
// et la version du modèle en service à chaque moment. Gardé seulement dans l'état de la page :
// rien dans le stockage du navigateur, tout disparaît au rechargement.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { explainDecision } from './explain.js'
import { FEEDBACK_WORDS } from './feedback.js'
import { formatMetric, readDate } from './format.js'
import { exampleLabel } from './schema.js'
import { trainingVerdict } from './training.js'

/** Au-delà de ce nombre de points, la frise défile de côté. */
export const VISIBLE_POINTS = 8


/**
 * @typedef {object} PredictionEntry
 * @property {'prediction'} kind
 * @property {number} id
 * @property {Date} at   heure de la ligne en base (created_at), sinon heure d'envoi
 * @property {string|null} version  version du modèle qui a décidé
 * @property {import('./components/decision/Decision.jsx').Prediction} prediction
 *
 * @typedef {object} TrainingEntry
 * @property {'training'} kind
 * @property {number} id
 * @property {Date} at   heure de la réponse
 * @property {string|null} version  version en service après l'entraînement : celle relue dans
 *   GET /health après la réponse ; si elle n'a pas pu être relue, celle que l'API donne pour un
 *   modèle promu, sinon celle lue avant le lancement (un modèle refusé ne change rien)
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
    version: response.model_version ?? null,
    prediction,
  }
}

/**
 * Point d'un entraînement terminé. before et after : modèle en service lu avant et après
 * (after vaut undefined si GET /health n'a pas répondu, voir servedModel dans health.js).
 */
export function trainingEntry(id, { preset, response, before, after, finishedAt }) {
  let version
  if (after !== undefined) version = after?.version ?? null
  else version = response.status === 'promoted' ? response.model_version : (before?.version ?? null)
  return { kind: 'training', id, at: finishedAt, version, preset, response, before, after }
}

/**
 * Bandeaux du dessus de la frise : une suite de points décidés ou laissés par la même version.
 * @param {(PredictionEntry|TrainingEntry)[]} entries
 * @returns {{version: string|null, from: number, to: number}[]}  from et to : positions incluses
 */
export function versionBands(entries) {
  const bands = []
  entries.forEach((entry, index) => {
    const last = bands.at(-1)
    if (last && last.version === entry.version) last.to = index
    else bands.push({ version: entry.version, from: index, to: index })
  })
  return bands
}

/** Texte d'un bandeau de version. */
export function bandLabel(version) {
  return version === null ? 'Modèle en service\u00a0: aucun' : `Modèle en service\u00a0: version ${version}`
}

/**
 * Ce que montre un point de la frise : marqueur, titre, ligne, avis.
 * @param {PredictionEntry|TrainingEntry} entry
 * @param {{feedback: 'agree'|'disagree', comment: string|null}} [feedback]  avis enregistré
 */
export function pointSummary(entry, feedback) {
  if (entry.kind === 'prediction') {
    const decision = explainDecision(entry.prediction.response)
    return {
      marker: decision.approved ? 'approved' : 'rejected',
      title: fileTitle(entry.prediction.profile),
      line: `${decision.approved ? 'accordé' : 'refusé'} · ${decision.probability}`,
      feedback: feedback ? `avis\u00a0: ${FEEDBACK_WORDS[feedback.feedback]}` : null,
    }
  }
  const promoted = entry.response.status === 'promoted'
  return {
    marker: promoted ? 'promoted' : 'model-rejected',
    title: `Entraînement ${entry.preset}`,
    line: promoted ? `promu · version ${entry.response.model_version}` : 'refusé',
    feedback: null,
  }
}

/**
 * Détail d'un point choisi, sous la frise.
 * @param {PredictionEntry|TrainingEntry} entry
 * @param {string} time  heure du point, déjà écrite
 * @param {{feedback: 'agree'|'disagree', comment: string|null}} [feedback]  avis enregistré
 */
export function pointDetail(entry, time, feedback) {
  if (entry.kind === 'prediction') {
    const { response, profile } = entry.prediction
    const decision = explainDecision(response)
    return {
      approved: decision.approved,
      title: `${fileTitle(profile)} · ${decision.title} · ${time}`,
      text:
        `Probabilité de défaut ${decision.probability}, pour un seuil de décision de ${decision.threshold}. ` +
        `Modèle ${response.model_name}, version ${response.model_version}.`,
      code: decision.inferenceId,
      codeLabel: null,
      feedback: feedback
        ? `Avis\u00a0: ${FEEDBACK_WORDS[feedback.feedback]}${feedback.comment ? ', avec un commentaire' : ''}`
        : 'Avis\u00a0: aucun',
    }
  }
  const verdict = trainingVerdict(entry.response, entry.before, entry.after)
  return {
    promoted: verdict.promoted,
    title: `Entraînement ${entry.preset} · ${verdict.title} · ${time}`,
    text:
      `${verdict.metricLabel}\u00a0: ${verdict.metric}, seuil de promotion\u00a0: ` +
      `${formatMetric(entry.response.promotion_threshold)}. ${verdict.sentence}` +
      (verdict.warning ? ` ${verdict.warning}` : ''),
    code: entry.response.run_id,
    codeLabel: 'Run MLflow',
    feedback: null,
  }
}

function fileTitle(profile) {
  return profile === null ? 'Nouveau dossier' : exampleLabel(profile)
}
