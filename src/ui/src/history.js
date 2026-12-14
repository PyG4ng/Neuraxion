// Suivi de la séance (partie Suivi) : les prédictions et les entraînements, dans l'ordre,
// et la version du modèle en service à chaque moment. Gardé seulement dans l'état de la page :
// rien dans le stockage du navigateur, tout disparaît au rechargement.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { explainDecision } from './explain.js'
import { FEEDBACK_WORDS } from './feedback.js'
import { readDate } from './format.js'
import { isInferenceId, UNREADABLE_INFERENCE_ID } from './inference.js'
import { exampleLabel } from './schema.js'
import { trainingVerdict } from './training.js'


/**
 * @typedef {object} PredictionEntry
 * @property {'prediction'} kind
 * @property {number} id
 * @property {Date} at   heure de la ligne en base (created_at), sinon heure d'envoi
 * @property {string|null} version  version du modèle qui a répondu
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
    version: response.model_version ?? null,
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
 * Bandeaux du dessus de la frise : une suite de points évalués ou laissés par la même version.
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
  if (version === undefined) return 'Modèle en service\u00a0: inconnu'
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
      line: `${decision.approved ? 'risque faible' : 'risque élevé'} · ${decision.probability}`,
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
 * Fiche du point choisi dans le Suivi, en lignes : chaque valeur à part, l'écran fait la mise en
 * page et écrit le numéro et l'heure du point.
 * @param {PredictionEntry|TrainingEntry} entry
 * @param {{feedback: 'agree'|'disagree', comment: string|null}} [feedback]  avis enregistré
 * @returns {{good: boolean, title: string, level: string,
 *   facts: {label: string, value: string, note: string|null}[],
 *   code: {label: string, value: string|null, missing: string}}}
 *   good : risque faible, ou modèle promu ; note : avertissement sous une valeur ; code :
 *   identifiant à recopier, null s'il est illisible, missing est alors écrit à sa place
 */
export function pointDetail(entry, feedback) {
  if (entry.kind === 'prediction') {
    const { response, profile } = entry.prediction
    const decision = explainDecision(response)
    return {
      good: decision.approved,
      title: fileTitle(profile),
      level: decision.title,
      facts: [
        { label: 'Risque estimé', value: decision.probability, note: null },
        { label: 'Seuil de décision', value: decision.threshold, note: null },
        { label: 'Modèle', value: `${response.model_name}, version ${response.model_version}`, note: null },
        { label: 'Avis', value: feedbackText(feedback), note: null },
      ],
      // Même règle que l'écran du résultat (ModelPanel) : un identifiant qui n'a pas la forme
      // d'un UUID n'est pas proposé à la copie.
      code: {
        label: 'Ligne en base',
        value: isInferenceId(response.inference_id) ? response.inference_id : null,
        missing: UNREADABLE_INFERENCE_ID,
      },
    }
  }
  const verdict = trainingVerdict(entry.response, entry.before, entry.after)
  const run = entry.response.run_id
  return {
    good: verdict.promoted,
    title: `Préréglage ${entry.preset}`,
    level: verdict.title,
    facts: [
      { label: 'Métrique', value: `${verdict.metricLabel}\u00a0: ${verdict.metric}`, note: null },
      { label: 'Seuil de promotion', value: verdict.promotionThreshold, note: null },
      // Le modèle en service au moment de la décision : il faut faire strictement mieux que lui. Pas
      // de ligne pour le premier entraînement, sans modèle à battre.
      ...(verdict.championMetric === null
        ? []
        : [{ label: 'Modèle en service à battre', value: verdict.championMetric, note: null }]),
      // Chaque modèle promu arrive avec son seuil de décision, choisi à l'entraînement : c'est lui
      // que la ligne du seuil suit sur le graphique quand la version répond aux demandes.
      ...(verdict.decisionThreshold === null
        ? []
        : [{ label: 'Seuil de décision', value: verdict.decisionThreshold, note: null }]),
      { label: 'Modèle', value: verdict.sentence, note: verdict.warning },
    ],
    code: {
      label: 'Run MLflow',
      value: typeof run === 'string' && run !== '' ? run : null,
      missing: 'L’API n’a pas renvoyé d’identifiant de run lisible.',
    },
  }
}

// Avis enregistré, tel que la fiche l'écrit : « D’accord », « Pas d’accord, avec un
// commentaire », « Aucun ». Le commentaire lui-même n'est pas recopié.
function feedbackText(feedback) {
  if (!feedback) return 'Aucun'
  const word = FEEDBACK_WORDS[feedback.feedback]
  return word.charAt(0).toUpperCase() + word.slice(1) + (feedback.comment ? ', avec un commentaire' : '')
}

function fileTitle(profile) {
  return profile === null ? 'Nouveau dossier' : exampleLabel(profile)
}
