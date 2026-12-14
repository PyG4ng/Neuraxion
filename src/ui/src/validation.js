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

// Nombre saisi à la française ou à l'anglaise : signe facultatif, partie entière en chiffres
// collés (12000) ou en groupes de trois séparés par une espace (12 000), partie décimale après
// une virgule ou un point (18,4 ou 18.4). Ni exposant, ni point entre les milliers, ni espace
// ailleurs qu'entre deux groupes de trois chiffres : « 12 34 » est refusé, et non lu 1234.
// Pour qu'on puisse modifier un nombre groupé sans créer une espace mal placée (effacer un 0 de
// « 23 000 » laissait « 23 00 »), le champ perd ses espaces quand on y entre (ungroupNumber) et les
// retrouve quand on en sort (tidyNumber).
const NUMBER_PATTERN = /^([+-]?)(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d*)(?:[.,](\d*))?$/
const GROUP_SEPARATORS = /[ \u00a0\u202f]/g
// Espace fine insécable entre les milliers, comme Intl.NumberFormat('fr-FR').
const THOUSANDS_SEPARATOR = '\u202f'

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 })

/** 40000 devient « 40 000 ». */
export function formatNumber(value) {
  return numberFormat.format(value)
}

/** Nombre saisi en français ou en anglais : 12000, 12 000, 18,4 ou 18.4. NaN sinon. */
export function parseNumber(text) {
  return readNumber(text)?.value ?? Number.NaN
}

// Découpe le texte saisi : signe, chiffres de la partie entière (sans les espaces) et chiffres
// de la partie décimale, gardés en texte pour les contrôles que la conversion fausserait.
// null si le texte n'est pas un nombre écrit comme le décrit NUMBER_PATTERN.
function readNumber(text) {
  const match = NUMBER_PATTERN.exec(String(text).trim())
  if (match === null) return null
  const [, sign, grouped, fraction = ''] = match
  const digits = grouped.replace(GROUP_SEPARATORS, '')
  if (digits === '' && fraction === '') return null
  return {
    value: Number(`${sign}${digits || '0'}.${fraction || '0'}`),
    negative: sign === '-',
    digits: digits || '0',
    fraction,
  }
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

  const number = readNumber(raw)
  const integer = field.kind === 'integer'
  if (number === null) return { error: integer ? 'doit être un nombre entier' : 'doit être un nombre' }
  const { value } = number
  if (!Number.isFinite(value)) return { error: 'doit être un nombre fini' }

  let { min, max } = field
  if (integer) {
    // Contrôles faits sur le texte saisi, car la conversion arrondit sans prévenir :
    // 3,0000000000000001 deviendrait 3, et 9007199254740993 deviendrait 9007199254740992.
    if (/[1-9]/.test(number.fraction)) return { error: 'doit être un nombre entier' }
    min = Math.max(min ?? -MAX_EXACT_INTEGER, -MAX_EXACT_INTEGER)
    max = Math.min(max ?? MAX_EXACT_INTEGER, MAX_EXACT_INTEGER)
    if (BigInt(number.digits) > BigInt(MAX_EXACT_INTEGER)) {
      return {
        error: number.negative
          ? `doit être supérieur ou égal à ${formatNumber(min)}`
          : `doit être inférieur ou égal à ${formatNumber(max)}`,
      }
    }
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

/**
 * Texte d'un champ numérique quand on y entre : un nombre bien écrit perd ses espaces (« 60 000 »
 * devient « 60000 »), pour qu'effacer ou ajouter un chiffre ne crée pas d'espace mal placée. Un
 * texte qui n'est pas un nombre bien écrit, ou celui d'une liste ou d'un texte libre, est rendu
 * inchangé : l'utilisateur voit ce qu'il a tapé, avec son erreur.
 */
export function ungroupNumber(field, text) {
  if (field.kind !== 'number' && field.kind !== 'integer') return text
  if (readNumber(text) === null) return text
  return String(text).trim().replace(GROUP_SEPARATORS, '')
}

/**
 * Texte d'un champ numérique réécrit à la française quand on le quitte : « 6000 » devient
 * « 6 000 », « 12000.5 » devient « 12 000,5 ». Les chiffres sont gardés tels quels (ni arrondi,
 * ni zéro ajouté), sauf les zéros de tête et, pour un entier, une partie décimale faite de zéros.
 * Un texte refusé par checkField, ou celui d'une liste ou d'un texte libre, est rendu inchangé :
 * l'utilisateur voit son erreur telle qu'il l'a tapée.
 */
export function tidyNumber(field, text) {
  if (field.kind !== 'number' && field.kind !== 'integer') return text
  // checkField ne donne une valeur qu'à un texte accepté et non vide.
  const { value } = checkField(field, text)
  if (value === undefined) return text
  const { negative, digits, fraction } = readNumber(text)
  const integer = digits.replace(/^0+(?=\d)/, '')
  // Un entier n'arrive ici qu'avec une partie décimale faite de zéros (checkField refuse les autres).
  const decimals = /^0*$/.test(fraction) ? '' : fraction
  const sign = negative && value !== 0 ? '-' : ''
  return `${sign}${groupThousands(integer)}${decimals ? `,${decimals}` : ''}`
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
  return numberText(value)
}

// Nombre affiché à la française, groupé par milliers : 12000 devient « 12 000 » et 18.4 devient
// « 18,4 ». Les chiffres sont ceux de String(value), sans arrondi : la valeur repart à
// l'identique. Une écriture avec exposant (1e+21) est laissée telle quelle.
function numberText(value) {
  const text = String(value)
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text)
  if (match === null) return text.replace('.', ',')
  const [, sign, digits, fraction] = match
  const grouped = groupThousands(digits)
  return fraction ? `${sign}${grouped},${fraction}` : `${sign}${grouped}`
}

function groupThousands(digits) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS_SEPARATOR)
}
