// Espace technique : les préréglages du contrat de l'API, le contrôle de la clé avant l'envoi,
// et les textes du verdict de POST /train (TrainResponse, docs/api.md).
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { formatMetric, formatPercent } from './format.js'

/**
 * Préréglages fixés par le contrat de l'API, dans l'ordre des cartes. label : leur nom à l'écran ;
 * expected : le résultat que docs/api.md annonce sur les prêts de 2014, face au modèle entraîné au
 * démarrage, affiché comme attendu ; why : sa raison, en quelques mots.
 */
export const PRESETS = [
  {
    id: 'default',
    label: 'Complet',
    description: 'Toute la période d’entraînement, avec la configuration finale du projet.',
    expected: 'refusé',
    why: 'même score que le modèle en service',
  },
  {
    id: 'rapide',
    label: 'Rapide',
    description: '50 000 prêts tirés au hasard : un peu plus court, pour un modèle un peu moins bon.',
    expected: 'refusé',
    why: 'moins bon que le modèle en service',
  },
  {
    id: 'faible',
    label: 'Volontairement faible',
    description: 'Une régression logistique sur deux variables, faite pour être refusée.',
    expected: 'refusé',
    why: 'sous le seuil de promotion',
  },
]

/** Préréglage choisi à l'arrivée dans l'Espace technique : celui de POST /train sans corps, le modèle du projet. */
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

/** Nom d'un préréglage à l'écran ; un préréglage inconnu garde son nom d'API. */
export function presetLabel(id) {
  return PRESETS.find((preset) => preset.id === id)?.label ?? id
}

/**
 * Métrique du modèle en service. GET /health ne la renvoie pas : elle n'est connue que si un
 * entraînement de la séance a promu la version servie. Sinon null, rien n'est supposé.
 * @param {{version: string}|null} model  modèle en service (GET /health)
 * @param {{response: object}[]} trainings  entraînements de la séance, dans l'ordre
 * @returns {{label: string, value: string}|null}
 */
export function servedMetric(model, trainings) {
  if (!model) return null
  const run = trainings.findLast(
    ({ response }) => response.status === 'promoted' && response.model_version === model.version,
  )
  if (!run) return null
  const { metric_name, metric_value } = run.response
  return { label: METRIC_LABELS[metric_name] ?? metric_name, value: formatMetric(metric_value) }
}

/**
 * Version qu'un entraînement a mise en service : celle de sa promotion, si GET /health, relu après
 * la réponse, la sert bien. null pour un refus, pour une promotion que l'API n'a pas chargée et
 * quand le modèle n'a pas pu être relu. Le verdict de l'Espace technique et le repère du graphique
 * du Suivi passent tous deux par ici.
 * @param {object} response  réponse 200 de POST /train
 * @param {{version: string}|null|undefined} after  modèle en service lu après la réponse
 * @returns {string|null}
 */
export function servedPromotion(response, after) {
  const version = response.model_version
  const served = response.status === 'promoted' && typeof version === 'string' && after?.version === version
  return served ? version : null
}

/**
 * Verdict de l'entraînement, avec les phrases du kit de design. Le verdict vient de status, jamais
 * recalculé. Pour l'expliquer, la métrique est seulement comparée au seuil de promotion (reached),
 * puis à celle du modèle en service au moment de la décision (champion_metric_value) : refusal dit
 * ce qui a manqué à un modèle refusé.
 *
 * Une promotion n'est pas toujours servie : si l'API n'arrive pas à recharger le modèle, elle
 * répond quand même 200 promoted (la promotion a eu lieu dans le registre) et /predict garde
 * l'ancien modèle, ou plus aucun (docs/api.md, POST /train). GET /health, relu après la réponse,
 * le dit : warning explique alors ce que servent vraiment les demandes de prêt.
 * @param {object} response  réponse 200 de POST /train, contrôlée par checkTraining (http.js)
 * @param {{name: string, version: string}|null|undefined} before  modèle en service au lancement,
 *   undefined s'il n'a pas pu être lu
 * @param {{name: string, version: string}|null|undefined} after  modèle en service lu après la
 *   réponse (servedModel, health.js) : null s'il n'y en a aucun, undefined si GET /health n'a pas
 *   répondu
 */
export function trainingVerdict(response, before, after) {
  const promoted = response.status === 'promoted'
  const reached = response.metric_value >= response.promotion_threshold
  // null : pas de modèle en service à battre (premier entraînement, ou modèle factice).
  const champion = response.champion_metric_value ?? null
  let refusal = null
  if (!promoted) {
    if (!reached) refusal = 'threshold'
    else if (champion !== null && response.metric_value <= champion) refusal = 'champion'
    else refusal = 'contract'
  }
  const version = response.model_version
  let sentence
  let warning = null
  if (promoted) {
    // Le nom du modèle n'est pas dans la réponse : il est lu dans GET /health.
    const loaded = servedPromotion(response, after) !== null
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
    if (current) sentence = `Le modèle en service reste ${current.name}, version ${current.version}.`
    else if (current === null) sentence = 'Aucun modèle n’est en service.'
    else sentence = 'Le modèle en service n’a pas pu être relu.'
  }
  return {
    promoted,
    // La version promue est bien celle qui répond aux demandes.
    served: servedPromotion(response, after) !== null,
    title: promoted ? 'Modèle promu' : 'Modèle refusé',
    sentence,
    warning,
    metricLabel: METRIC_LABELS[response.metric_name] ?? response.metric_name,
    metric: formatMetric(response.metric_value),
    reached,
    promotionThreshold: formatMetric(response.promotion_threshold),
    championMetric: champion === null ? null : formatMetric(champion),
    // threshold : seuil non atteint ; champion : pas mieux que le modèle en service ; contract : les
    // deux sont passés, le refus vient des variables (docs/api.md). null pour un modèle promu.
    refusal,
    decisionThreshold: promoted ? formatPercent(response.decision_threshold) : null,
  }
}

/**
 * Station devant laquelle s'arrête le candidat sur le parcours de l'Espace technique : la première
 * épreuve qu'il rate. Sous le seuil, il reste devant la barre. S'il l'atteint sans faire mieux que
 * le modèle en service, ou avec des variables hors du contrat, il franchit la barre et s'arrête
 * devant le modèle en service. Le dessin suit donc la même cause que le texte sous la barre.
 * @param {{promoted: boolean, refusal: 'threshold'|'champion'|'contract'|null}} verdict  verdict
 *   de trainingVerdict
 * @returns {'gate'|'served'|null}  gate : devant la barre ; served : devant le modèle en service ;
 *   null : promu, aucune épreuve ne l'arrête
 */
export function candidateStop({ promoted, refusal }) {
  if (promoted === true && refusal === null) return null
  if (promoted === false && refusal === 'threshold') return 'gate'
  if (promoted === false && (refusal === 'champion' || refusal === 'contract')) return 'served'
  throw new Error(`verdict incohérent : promoted vaut ${promoted}, la cause du refus ${refusal}`)
}
