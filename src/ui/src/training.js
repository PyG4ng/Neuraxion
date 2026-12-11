// Espace Modèle : les préréglages du contrat de l'API, le contrôle de la clé avant l'envoi,
// et les textes du verdict de POST /train (TrainResponse, docs/api.md).
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { formatMetric, formatPercent } from './format.js'

/** Préréglages fixés par le contrat de l'API, dans l'ordre des cartes. */
export const PRESETS = [
  { id: 'default', description: 'Toute la période d’entraînement, avec la configuration finale du projet.' },
  { id: 'rapide', description: '50 000 prêts tirés au hasard : un peu plus court, pour un modèle un peu moins bon.' },
  { id: 'faible', description: 'Une régression logistique sur deux variables, faite pour être refusée.' },
]

/** Préréglage choisi à l'arrivée dans l'espace Modèle : le modèle du projet, celui que la démonstration promeut. */
export const DEFAULT_PRESET = 'default'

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

/**
 * Vrai si l'API a refusé la clé (401 sans clé, 403 clé fausse) : l'erreur s'affiche alors sous le
 * champ de la clé. Les autres (409, 422, 500, 501, API injoignable) ne disent rien de la clé.
 */
export function keyRefused(error) {
  return error?.status === 401 || error?.status === 403
}

/**
 * Modèle en service au lancement d'un entraînement : celui que GET /health vient de relire, ou,
 * si la relecture n'a pas répondu (undefined, voir servedModel dans health.js), celui du voyant.
 * Le voyant peut avoir jusqu'à 30 s de retard : un entraînement lancé ailleurs (curl,
 * docs/demo.md) a pu promouvoir une version entre-temps.
 */
export function modelAtLaunch(read, shown) {
  return read === undefined ? shown : read
}

// Libellés des métriques connues ; une autre garde son nom d'API.
const METRIC_LABELS = { roc_auc: 'ROC-AUC sur les prêts de 2014' }

/**
 * Verdict de l'entraînement, avec les phrases du kit de design. Le verdict vient de status, jamais
 * recalculé ; la pastille compare seulement la métrique au seuil de promotion.
 *
 * Une promotion n'est pas toujours servie : si l'API n'arrive pas à recharger le modèle, elle
 * répond quand même 200 promoted (la promotion a eu lieu dans le registre) et /predict garde
 * l'ancien modèle, ou plus aucun (docs/api.md, POST /train). GET /health, relu après la réponse,
 * le dit : warning explique alors ce que servent vraiment les demandes de prêt.
 * @param {object} response  réponse 200 de POST /train, contrôlée par checkTraining (http.js)
 * @param {{name: string, version: string}|null} before  modèle en service au lancement
 * @param {{name: string, version: string}|null|undefined} after  modèle en service lu après la
 *   réponse (servedModel, health.js) : null s'il n'y en a aucun, undefined si GET /health n'a pas
 *   répondu
 */
export function trainingVerdict(response, before, after) {
  const promoted = response.status === 'promoted'
  const reached = response.metric_value >= response.promotion_threshold
  const version = response.model_version
  let sentence
  let warning = null
  if (promoted) {
    // Le nom du modèle n'est pas dans la réponse : il est lu dans GET /health.
    const loaded = after?.version === version
    const name = loaded ? after.name : before?.name
    if (loaded) {
      const served = name ? `${name}, version ${version}` : `La version ${version}`
      sentence = before ? `${served}, remplace la version ${before.version}.` : `${served} est maintenant en service.`
    } else {
      const subject = name ? `${name}, version ${version},` : `La version ${version}`
      if (after === undefined) {
        sentence = `${subject} est promue dans le registre.`
        warning = 'Le modèle en service n’a pas pu être relu : voyez l’état du système, en haut à droite.'
      } else {
        sentence = `${subject} est promue dans le registre, mais l’API n’a pas pu la charger.`
        warning =
          after === null
            ? 'Aucun modèle n’est en service : les demandes de prêt ne peuvent pas aboutir.'
            : `Les demandes de prêt utilisent ${after.version === before?.version ? 'encore ' : ''}la version ${after.version}.`
      }
    }
  } else {
    const current = after === undefined ? before : after
    sentence = current
      ? `Le modèle en service reste ${current.name}, version ${current.version}.`
      : 'Aucun modèle n’est en service.'
  }
  return {
    promoted,
    title: promoted ? 'Modèle promu' : 'Modèle refusé',
    sentence,
    warning,
    metricLabel: METRIC_LABELS[response.metric_name] ?? response.metric_name,
    metric: formatMetric(response.metric_value),
    reached,
    promotionThreshold: formatMetric(response.promotion_threshold),
    decisionThreshold: promoted ? formatPercent(response.decision_threshold) : null,
  }
}
