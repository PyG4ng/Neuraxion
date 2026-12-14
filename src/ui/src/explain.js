// Le résultat de POST /predict écrit en mots de risque (risque de défaut faible ou élevé), et les
// erreurs de l'API expliquées.
//
// Les erreurs de l'API suivent le format commun {detail, code, errors} (docs/api.md). Les écrans
// affichent detail tel quel (messages.js) ; explainError en tire ce que detail ne dit pas : les
// champs refusés par un 422, placés sous les champs du dossier, et le conseil affiché quand le
// formulaire ne se charge pas ou quand un 422 vise un champ que le formulaire ne connaît pas.
// Chaque conseil dit si la saisie est en cause, puis quoi faire.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { formatPercent, readDate } from './format.js'

// Champ des erreurs qui portent sur tout le corps de la requête (BODY_FIELD, src/api/errors.py).
const BODY_FIELD = 'corps'
const INPUT_NOT_AT_FAULT = "La saisie n'est pas en cause"
// Assez pour départager deux valeurs proches, sans afficher le bruit des calculs.
const MAX_PERCENT_DIGITS = 4
/** Décimales d'une probabilité de défaut à l'écran. */
export const PROBABILITY_DIGITS = 2

/**
 * Probabilité et seuil en pourcentages. La probabilité a toujours deux décimales (« 9,10 % »),
 * ou davantage s'il le faut pour que deux valeurs différentes ne s'affichent pas pareil : 0,30996
 * et 0,31 donnent « 30,996 % » et « 31 % », et non « 31,00 % » à côté de « Risque de défaut
 * faible ». Le seuil garde son écriture la plus courte.
 */
export function formatPercentPair(probability, threshold) {
  let digits = PROBABILITY_DIGITS
  while (
    digits < MAX_PERCENT_DIGITS &&
    probability !== threshold &&
    formatPercent(probability, digits) === formatPercent(threshold, digits)
  ) {
    digits += 1
  }
  // Encore pareilles à la précision maximale : les deux s'affichent arrondies, sans rien inventer.
  // La phrase du résultat et l'écart (marginToThreshold, scale.js) disent de quel côté on est.
  return {
    probability: formatPercent(probability, digits, PROBABILITY_DIGITS),
    threshold: formatPercent(threshold, digits),
  }
}

/**
 * Résultat de POST /predict (PredictResponse, docs/api.md) en mots de risque. L'outil estime un
 * risque, il n'accorde ni ne refuse de prêt : la décision approve de l'API se lit « Risque de
 * défaut faible », reject « Risque de défaut élevé ». La réponse a été contrôlée par
 * checkPrediction (http.js) : la décision suit le seuil de décision. Le niveau vient de l'API,
 * jamais recalculé ici.
 * @param {object} response
 */
export function explainDecision(response) {
  const probability = response.default_probability
  const threshold = response.decision_threshold
  const approved = response.decision === 'approve'
  const texts = formatPercentPair(probability, threshold)
  const reason = approved
    ? `Le risque estimé, ${texts.probability}, est sous le seuil de décision, ${texts.threshold}.`
    : `Le risque estimé, ${texts.probability}, atteint ou dépasse le seuil de décision, ${texts.threshold}.`
  return {
    approved,
    title: approved ? 'Risque de défaut faible' : 'Risque de défaut élevé',
    probability: texts.probability,
    threshold: texts.threshold,
    reason,
    inferenceId: typeof response.inference_id === 'string' && response.inference_id ? response.inference_id : null,
    createdAt: readDate(response.created_at),
  }
}

/**
 * Erreur expliquée : titre, message et conseil selon code, et champs refusés.
 * @param {Error} error  ApiError de http.js (code, status, detail, errors), ou toute autre erreur
 * @param {object} [options]
 * @param {import('./schema.js').Field[]} [options.fields]  champs du formulaire, pour nommer les champs refusés
 * @param {'predict'|'schema'} [options.during]  envoi de la demande, ou chargement du formulaire
 * @returns {{title: string, message: string, advice: string,
 *   details: {label: string, message: string}[], fieldErrors: Object<string, string>,
 *   formOnly: boolean}}
 *   details : toutes les erreurs de champ, listées sur l'écran d'erreur ; fieldErrors : celles qui
 *   portent sur un champ du formulaire, affichées sous ce champ ; formOnly : vrai quand toutes
 *   portent sur un champ du formulaire, la saisie suffit alors et l'écran d'erreur n'est pas
 *   montré. Si une erreur vise aussi un champ inconnu ou le corps, formOnly est faux : l'écran
 *   d'erreur montre la liste et le conseil de recharger la page, en plus des messages sous les
 *   champs.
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
            ? "L'API a répondu sans résultat exploitable : le niveau de risque, la probabilité, le seuil ou " +
              'le modèle manque, ou ils ne concordent pas.'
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
    formOnly: !outsideForm,
  })
}

function explanation({ title, message, advice = '', details = [], fieldErrors = {}, formOnly = false }) {
  return { title, message, advice, details, fieldErrors, formOnly }
}

function detailOf(error, fallback) {
  return typeof error?.message === 'string' && error.message ? error.message : fallback
}

function isFieldError(item) {
  return item !== null && typeof item === 'object' && typeof item.field === 'string' && typeof item.message === 'string'
}
