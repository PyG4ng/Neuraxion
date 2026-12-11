// Mise en forme à la française des montants, heures, métriques et valeurs d'un dossier.
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { formatNumber } from './validation.js'
import { valueLabel } from './labels.js'

// Espace insécable entre un nombre et son unité : « 8 000 $ » ne se coupe pas en fin de ligne.
const NBSP = ' '

// Unités qui gardent leur s au singulier.
const INVARIABLE_UNITS = new Set(['mois', 'fois'])

const metricFormat = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })
const percentFormats = new Map()
const timeFormats = new Map()
const dayFormats = new Map()

/** 8000 devient « 8 000 $ ». */
export function formatDollars(value) {
  return `${formatNumber(value)}${NBSP}$`
}

/** ROC-AUC et seuil de promotion : quatre décimales, jamais en pourcentage (0,6690). */
export function formatMetric(value) {
  return metricFormat.format(value)
}

/**
 * Part entre 0 et 1 écrite en pourcentage, sans zéro inutile : 0,31 donne « 31 % », 0,315
 * « 31,5 % ». Au-delà de maxDigits décimales, le pourcentage est arrondi. minDigits impose des
 * décimales même nulles : avec 2, 0,189 donne « 18,90 % ». L'espace avant % est toujours la même,
 * quel que soit le navigateur.
 */
export function formatPercent(value, maxDigits = 2, minDigits = 0) {
  const key = `${maxDigits}-${minDigits}`
  if (!percentFormats.has(key)) {
    percentFormats.set(
      key,
      new Intl.NumberFormat('fr-FR', {
        style: 'percent',
        minimumFractionDigits: Math.min(minDigits, maxDigits),
        maximumFractionDigits: maxDigits,
      }),
    )
  }
  return percentFormats.get(key).format(value).replace(/\s*%$/u, `${NBSP}%`)
}

/**
 * Lit une date de l'API (ISO 8601, avec des microsecondes chez Python). null si elle manque ou
 * est illisible.
 */
export function readDate(text) {
  if (text instanceof Date) return Number.isNaN(text.getTime()) ? null : text
  if (typeof text !== 'string') return null
  const date = new Date(text.replace(/(\.\d{3})\d+/, '$1'))
  return Number.isNaN(date.getTime()) ? null : date
}

/** Heure seule, « 10:15:42 », dans le fuseau du navigateur (ou dans timeZone). */
export function formatTime(date, timeZone) {
  if (!timeFormats.has(timeZone)) {
    timeFormats.set(timeZone, new Intl.DateTimeFormat('fr-FR', { timeStyle: 'medium', timeZone }))
  }
  return timeFormats.get(timeZone).format(date)
}

/** Date et heure courtes, « 10 déc. 2026 à 10:17:08 ». */
export function formatDayTime(date, timeZone) {
  if (!dayFormats.has(timeZone)) {
    dayFormats.set(timeZone, new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone }))
  }
  return `${dayFormats.get(timeZone).format(date)} à ${formatTime(date, timeZone)}`
}

/** Temps écoulé en minutes et secondes, « 00:27 » ; les minutes continuent après 59. */
export function formatElapsed(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * Unité d'une valeur, accordée : « pourcentage » s'écrit %, et une unité au pluriel passe au
 * singulier sous 2 (1 demande, 1 dollar par an, mais 1 mois).
 */
export function unitFor(unit, value) {
  if (!unit) return ''
  if (unit === 'pourcentage') return '%'
  const [first, ...rest] = unit.split(' ')
  if (Math.abs(value) >= 2 || !first.endsWith('s') || INVARIABLE_UNITS.has(first)) return unit
  return [first.slice(0, -1), ...rest].join(' ')
}

/**
 * Valeur envoyée à l'API, telle que la montre l'onglet Le dossier : « 12 000 dollars »,
 * « 18,5 % », « Locataire ». Une valeur facultative absente s'affiche « Non renseigné ».
 * @param {import('./schema.js').Field} field
 * @param {string|number|null|undefined} value  valeur du corps de POST /predict
 */
export function formatFieldValue(field, value) {
  if (value === null || value === undefined) return 'Non renseigné'
  if (field.kind === 'select') return valueLabel(field.name, value)
  if (typeof value !== 'number') return String(value)
  const unit = unitFor(field.unit, value)
  return unit ? `${formatNumber(value)}${NBSP}${unit}` : formatNumber(value)
}

/** « 1 champ », « 7 champs » : le nom suit le nombre. */
export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`
}
