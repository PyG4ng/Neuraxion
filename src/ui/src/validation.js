// Contrôle des valeurs saisies, avant l'envoi à POST /predict.
//
// Les messages reprennent ceux de l'API (src/api/errors.py) : une valeur refusée ici le serait
// aussi par l'API, avec la même explication. L'API reste la seule juge : ce contrôle évite
// seulement un aller-retour pour une erreur évidente (valeur hors bornes, champ vide).
//
// Les valeurs saisies sont gardées en texte (ce que contient le champ) et converties au moment
// de l'envoi : l'API veut des nombres JSON, jamais du texte ("12000" est refusé).

// Au-delà de 2^53, l'API refuse un entier, qui ne passerait pas sans perte au modèle.
const MAX_EXACT_INTEGER = 2 ** 53

// 12000, 12 000, 18,4 ou 18.4 ; ni exposant, ni séparateur de milliers avec un point.
const NUMBER_PATTERN = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/
const SPACES = /[\s  ]/g

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 })
const percentFormat = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 })

/** 40000 devient « 40 000 ». */
export function formatNumber(value) {
  return numberFormat.format(value)
}

/** 0.234 devient « 23,4 % ». */
export function formatPercent(value) {
  return percentFormat.format(value)
}

/** Nombre saisi en français ou en anglais : 12000, 12 000, 18,4 ou 18.4. NaN sinon. */
export function parseNumber(text) {
  const compact = String(text).replace(SPACES, '')
  if (!NUMBER_PATTERN.test(compact)) return Number.NaN
  return Number(compact.replace(',', '.'))
}

/** Aide affichée sous un champ : bornes, nombre entier, unité. */
export function describeField(field) {
  const parts = []
  const { min, max } = field
  if (min !== undefined && max !== undefined) parts.push(`entre ${formatNumber(min)} et ${formatNumber(max)}`)
  else if (min !== undefined) parts.push(`au moins ${formatNumber(min)}`)
  else if (max !== undefined) parts.push(`au plus ${formatNumber(max)}`)
  if (field.kind === 'integer') parts.push('nombre entier')
  if (field.unit) parts.push(field.unit)
  const text = parts.join(' · ')
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : ''
}

/**
 * Vérifie la valeur d'un champ.
 * Pour une liste déroulante, le texte est la position de la valeur choisie dans field.options.
 * @returns {{value?: string|number, error?: string}}  ni value ni error : champ facultatif laissé vide
 */
export function checkField(field, text) {
  const raw = text ?? ''
  if (raw.trim() === '') {
    return field.required ? { error: 'champ obligatoire manquant' } : {}
  }
  if (field.kind === 'select') {
    const value = field.options[Number(raw)]
    if (value === undefined) {
      return { error: `valeur non permise, valeurs possibles : ${field.options.join(', ')}` }
    }
    return { value }
  }
  if (field.kind === 'text') {
    // PostgreSQL ne sait pas stocker le caractère NUL : l'API le refuse.
    if (raw.includes('\u0000')) return { error: 'doit être une chaîne de caractères valide' }
    return { value: raw }
  }

  const value = parseNumber(raw)
  const integer = field.kind === 'integer'
  if (Number.isNaN(value)) return { error: integer ? 'doit être un nombre entier' : 'doit être un nombre' }
  if (!Number.isFinite(value)) return { error: 'doit être un nombre fini' }
  if (integer && !Number.isInteger(value)) return { error: 'doit être un nombre entier' }

  let { min, max } = field
  if (integer) {
    min = Math.max(min ?? -MAX_EXACT_INTEGER, -MAX_EXACT_INTEGER)
    max = Math.min(max ?? MAX_EXACT_INTEGER, MAX_EXACT_INTEGER)
  }
  if (min !== undefined && value < min) return { error: `doit être supérieur ou égal à ${formatNumber(min)}` }
  if (max !== undefined && value > max) return { error: `doit être inférieur ou égal à ${formatNumber(max)}` }
  return { value }
}

/**
 * Vérifie tout le formulaire.
 * @returns {{payload: object|null, errors: Object<string, string>}}
 *   payload : corps de POST /predict, null si un champ est refusé. Un champ facultatif vide
 *   n'y figure pas : l'API le reçoit alors comme absent (null).
 */
export function validateForm(fields, values) {
  const payload = {}
  const errors = {}
  for (const field of fields) {
    const { value, error } = checkField(field, values[field.name])
    if (error) errors[field.name] = error
    else if (value !== undefined) payload[field.name] = value
  }
  return Object.keys(errors).length > 0 ? { payload: null, errors } : { payload, errors }
}

/** Formulaire vide. */
export function emptyValues(fields) {
  return Object.fromEntries(fields.map((field) => [field.name, '']))
}

/** Valeurs du formulaire pour un exemple de GET /schema. Un champ absent de l'exemple reste vide. */
export function valuesFromExample(fields, example) {
  return Object.fromEntries(
    fields.map((field) => {
      const value = example?.[field.name]
      return [field.name, value === undefined || value === null ? '' : toText(field, value)]
    }),
  )
}

function toText(field, value) {
  if (field.kind === 'select') {
    const position = field.options.indexOf(value)
    return position === -1 ? '' : String(position)
  }
  if (field.kind === 'text') return String(value)
  // Nombre affiché à la française : 18.4 devient 18,4.
  return String(value).replace('.', ',')
}
