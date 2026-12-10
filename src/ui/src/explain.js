// Textes de la carte affichée sous le formulaire : la décision de POST /predict, expliquée, ou
// l'erreur qui l'a empêchée.
//
// Les erreurs de l'API suivent le format commun {detail, code, errors} (docs/api.md). Le texte
// affiché dépend de code, qui est stable, et non de detail, qui peut être reformulé : detail
// n'est repris que là où il précise la cause (erreur interne, requête refusée). Chaque message
// dit si la saisie est en cause, puis ce qu'il faut faire.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

// Champ des erreurs qui portent sur tout le corps de la requête (BODY_FIELD, src/api/errors.py).
const BODY_FIELD = 'corps'
const INPUT_NOT_AT_FAULT = "La saisie n'est pas en cause"
// Assez pour départager deux valeurs proches, sans afficher le bruit des calculs.
const MAX_PERCENT_DIGITS = 4

const percentFormats = new Map()

function formatPercent(value, digits) {
  if (!percentFormats.has(digits)) {
    percentFormats.set(digits, new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: digits }))
  }
  return percentFormats.get(digits).format(value)
}

/**
 * Probabilité et seuil en pourcentages, avec une décimale, ou davantage s'il le faut pour que
 * deux valeurs différentes ne s'affichent pas pareil : 0,3096 et 0,31 donnent « 30,96 % » et
 * « 31 % », et non deux fois « 31 % » à côté de « Prêt accordé ».
 */
export function formatPercentPair(probability, threshold) {
  let digits = 1
  while (
    digits < MAX_PERCENT_DIGITS &&
    probability !== threshold &&
    formatPercent(probability, digits) === formatPercent(threshold, digits)
  ) {
    digits += 1
  }
  return { probability: formatPercent(probability, digits), threshold: formatPercent(threshold, digits) }
}

/**
 * Date ISO 8601 de l'API, en clair : « 10 décembre 2026 à 00:15:42 », dans le fuseau du
 * navigateur (ou dans timeZone). null si la date manque ou est illisible.
 */
export function formatDateTime(text, timeZone) {
  if (typeof text !== 'string') return null
  // Python écrit des microsecondes (.120000) ; la norme de JavaScript ne prévoit que les millisecondes.
  const date = new Date(text.replace(/(\.\d{3})\d+/, '$1'))
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'medium', timeZone }).format(date)
}

/**
 * Décision de POST /predict (PredictResponse, docs/api.md), expliquée.
 * La réponse a été contrôlée par checkPrediction (http.js) : la décision suit le seuil.
 * @param {object} response
 * @param {{timeZone?: string}} [options]  fuseau de la date affichée ; celui du navigateur par défaut
 */
export function explainDecision(response, { timeZone } = {}) {
  const probability = response.default_probability
  const threshold = response.decision_threshold
  const approved = response.decision === 'approve'
  const texts = formatPercentPair(probability, threshold)
  let reason
  if (approved) reason = 'La probabilité de défaut reste sous le seuil : le prêt est accordé.'
  else if (probability > threshold) reason = 'La probabilité de défaut dépasse le seuil : le prêt est refusé.'
  else reason = 'La probabilité de défaut atteint le seuil : le prêt est refusé.'
  return {
    approved,
    title: approved ? 'Prêt accordé' : 'Prêt refusé',
    probability: texts.probability,
    threshold: texts.threshold,
    reason,
    // Positions sur la jauge, en pourcentage de sa largeur.
    gauge: { probability: toPosition(probability), threshold: toPosition(threshold) },
    inferenceId: typeof response.inference_id === 'string' && response.inference_id ? response.inference_id : null,
    recordedAt: formatDateTime(response.created_at, timeZone),
  }
}

/**
 * Erreur expliquée, pour la carte affichée à la place du résultat.
 * @param {Error} error  ApiError de http.js (code, status, detail, errors), ou toute autre erreur
 * @param {object} [options]
 * @param {import('./schema.js').Field[]} [options.fields]  champs du formulaire, pour nommer les champs refusés
 * @param {'predict'|'schema'} [options.during]  envoi de la demande, ou chargement du formulaire
 * @returns {{title: string, message: string, advice: string,
 *   details: {label: string, message: string}[], fieldErrors: Object<string, string>}}
 *   details : erreurs de champ listées dans la carte ; fieldErrors : celles qui portent sur un
 *   champ du formulaire, affichées aussi sous ce champ.
 */
export function explainError(error, { fields = [], during = 'predict' } = {}) {
  const sending = during === 'predict'
  switch (error?.code) {
    case 'API_UNREACHABLE':
      return explanation({
        title: "L'API ne répond pas",
        message: 'Le backend est arrêté, ou il est encore en train de démarrer.',
        advice: sending
          ? `${INPUT_NOT_AT_FAULT} : vérifiez que le backend est lancé et attendez qu'il soit prêt, ` +
            'puis renvoyez la demande.'
          : 'Au premier lancement, il peut mettre plusieurs minutes à répondre. ' +
            "Attendez qu'il soit prêt, puis réessayez.",
      })
    case 'VALIDATION_ERROR':
      return explainRefusedFields(error, fields)
    case 'MODEL_UNAVAILABLE':
      return explanation({
        title: "Aucun modèle n'est en service",
        message:
          "L'API répond, mais aucun modèle validé n'est chargé : " +
          "elle ne peut pas estimer le risque pour l'instant.",
        advice:
          (sending ? `${INPUT_NOT_AT_FAULT}. ` : '') +
          "Un modèle est servi dès qu'un entraînement est validé (POST /train). " +
          'Le détail est dans les logs du backend.',
      })
    case 'DATABASE_UNAVAILABLE':
      return explanation({
        title: 'La base de données ne répond pas',
        message: "L'API n'a pas pu enregistrer la demande, et elle ne donne pas de réponse sans cet enregistrement.",
        advice: sending
          ? `${INPUT_NOT_AT_FAULT} : renvoyez la demande dans quelques instants.`
          : 'Réessayez dans quelques instants.',
      })
    case 'INTERNAL_ERROR':
      return explanation({
        title: "Erreur interne de l'API",
        message: detailOf(error, "L'API a rencontré une erreur imprévue."),
        advice: sending ? `${INPUT_NOT_AT_FAULT} : l'erreur vient du backend.` : '',
      })
    case 'BAD_REQUEST':
    case 'PAYLOAD_TOO_LARGE':
      return explanation({
        title: "Requête refusée par l'API",
        message: detailOf(error, 'La requête est mal formée.'),
        advice: 'Rechargez la page, puis renvoyez la demande.',
      })
    case 'UNEXPECTED_RESPONSE':
      return explanation({
        title: "Réponse inattendue de l'API",
        message:
          sending && error.status === 200
            ? "L'API a répondu sans décision exploitable : la décision, la probabilité, le seuil ou le modèle " +
              'manque, ou ils ne concordent pas.'
            : `L'API a répondu (statut ${error.status}) dans un format que l'interface ne sait pas lire.`,
        advice:
          'Rechargez la page. Si le problème persiste, ' +
          "l'interface et l'API ne suivent sans doute pas la même version du contrat.",
      })
    default:
      // Code que l'interface ne prévoit pas, ou erreur hors de l'API : le message reçu est affiché.
      return explanation({
        title: sending ? "La demande n'a pas abouti" : 'Erreur inattendue',
        message: detailOf(error, 'Erreur inconnue.'),
      })
  }
}

// 422 : chaque erreur nomme un champ. Celles qui portent sur un champ du formulaire s'affichent
// aussi sous ce champ ; les autres (champ inconnu, corps de la requête) signalent un formulaire
// qui ne correspond plus au contrat de l'API.
function explainRefusedFields(error, fields) {
  const labels = new Map(fields.map((field) => [field.name, field.label]))
  const refused = Array.isArray(error.errors) ? error.errors.filter(isFieldError) : []
  const fieldErrors = {}
  const details = []
  let outsideForm = refused.length === 0
  for (const { field, message } of refused) {
    if (labels.has(field)) {
      fieldErrors[field] ??= message
      details.push({ label: labels.get(field), message })
    } else {
      outsideForm = true
      details.push({ label: field === BODY_FIELD ? 'Corps de la demande' : field, message })
    }
  }
  let message = "L'API a refusé la demande : elle ne respecte pas le contrat de données."
  if (refused.length === 1) message = "L'API a refusé la demande : un champ ne respecte pas le contrat de données."
  if (refused.length > 1) {
    message = `L'API a refusé la demande : ${refused.length} champs ne respectent pas le contrat de données.`
  }
  return explanation({
    title: "Des valeurs sont refusées par l'API",
    message,
    advice: outsideForm
      ? "Le formulaire ne correspond plus au contrat de l'API : rechargez la page, puis renvoyez la demande."
      : 'Corrigez les champs signalés, puis renvoyez la demande.',
    details,
    fieldErrors,
  })
}

function explanation({ title, message, advice = '', details = [], fieldErrors = {} }) {
  return { title, message, advice, details, fieldErrors }
}

function detailOf(error, fallback) {
  return typeof error?.message === 'string' && error.message ? error.message : fallback
}

function isFieldError(item) {
  return item !== null && typeof item === 'object' && typeof item.field === 'string' && typeof item.message === 'string'
}

// Une décimale de pourcentage suffit à placer un repère sur la jauge.
function toPosition(value) {
  return Math.min(100, Math.max(0, Math.round(value * 1000) / 10))
}
