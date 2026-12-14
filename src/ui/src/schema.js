// Lecture de la réponse de GET /schema (docs/api.md, section « GET /schema »).
//
// L'API publie le JSON Schema que build_request_model() (src/api/schemas.py) produit à partir
// du contrat de données (contracts/features.yaml). On en tire la liste des champs du formulaire :
// aucun champ n'est écrit à la main dans l'interface, si bien qu'un changement du contrat
// ne demande aucun changement ici.
//
// Formes publiées par build_request_model(), toutes reconnues :
//   nombre ou entier       {type: "number" | "integer", minimum?, maximum?}
//   valeurs permises       {type: "string", enum: [...]}  ou  {type: "number" | "integer", enum: [...]}
//   texte libre            {type: "string"}
//   champ facultatif       anyOf: [une des formes ci-dessus, {type: "null"}], default: null
// Le libellé (label du contrat) est dans title, l'unité dans description (« Unité : dollars »).

/**
 * Un champ du formulaire.
 * @typedef {object} Field
 * @property {string} name             nom de la variable, envoyé tel quel à l'API
 * @property {string} label            libellé affiché
 * @property {'number'|'integer'|'text'|'select'} kind  type de saisie
 * @property {'number'|'integer'|'string'} valueType     type de la valeur envoyée
 * @property {boolean} required
 * @property {number} [min]
 * @property {number} [max]
 * @property {Array<string|number>} [options]  valeurs permises, pour une liste déroulante
 * @property {string} [unit]
 */

const UNIT_PREFIX = 'Unité : '

// Noms des profils de contracts/examples.json, avec leur accent. Un autre profil garde son nom.
const PROFILE_LABELS = { prudent: 'Prudent', moyen: 'Moyen', risque: 'Risqué' }

/**
 * Champs du formulaire, dans l'ordre du contrat.
 * @param {object} requestSchema  request_schema de la réponse de GET /schema
 * @returns {Field[]}
 */
export function parseFields(requestSchema) {
  const properties = requestSchema?.properties
  if (!properties || typeof properties !== 'object' || Object.keys(properties).length === 0) {
    throw new Error("Le schéma reçu de l'API ne décrit aucun champ.")
  }
  const required = new Set(Array.isArray(requestSchema.required) ? requestSchema.required : [])
  return Object.entries(properties).map(([name, property]) => toField(name, property, required.has(name)))
}

/**
 * Place des champs dans l'écran du dossier : les nombres et textes obligatoires à gauche, les
 * valeurs permises obligatoires à droite en tuiles, les facultatifs repliés dessous. Chaque groupe
 * garde l'ordre du contrat.
 * @param {Field[]} fields
 * @returns {{numbers: Field[], choices: Field[], optional: Field[], order: Field[]}}
 *   order : les trois groupes à la suite, dans l'ordre de l'écran (celui de la touche Tab)
 */
export function layoutFields(fields) {
  const numbers = fields.filter((field) => field.required && field.kind !== 'select')
  const choices = fields.filter((field) => field.required && field.kind === 'select')
  const optional = fields.filter((field) => !field.required)
  return { numbers, choices, optional, order: [...numbers, ...choices, ...optional] }
}

/**
 * Espace insécable entre un nombre et ce qui le suit : « 75 % » ou « 6 mois » ne se coupent pas
 * en fin de ligne. Seule l'espace change, le texte reste celui du contrat.
 */
export function keepNumbersWithWords(text) {
  return text.replace(/(\d) (?=\S)/g, '$1\u00a0')
}

/** Identifiant HTML du champ, pour le libellé, les messages et le focus. */
export function fieldId(name) {
  return `champ-${name}`
}

/** Libellé du bouton d'un exemple : « risque » devient « Risqué ». */
export function exampleLabel(profile) {
  if (PROFILE_LABELS[profile]) return PROFILE_LABELS[profile]
  const words = profile.replaceAll('_', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function toField(name, property, required) {
  const branch = valueBranch(property)
  const options = Array.isArray(branch.enum) ? branch.enum : 'const' in branch ? [branch.const] : undefined
  const valueType = valueTypeOf(branch.type, options)
  return {
    name,
    label: typeof property.title === 'string' && property.title ? keepNumbersWithWords(property.title) : name,
    kind: options ? 'select' : valueType === 'string' ? 'text' : valueType,
    valueType,
    required,
    min: finiteOrUndefined(branch.minimum),
    max: finiteOrUndefined(branch.maximum),
    options,
    unit: unitOf(property.description),
  }
}

// Un champ facultatif est publié comme anyOf : [forme de la variable, {type: "null"}].
function valueBranch(property) {
  if (Array.isArray(property.anyOf)) {
    const branches = property.anyOf.filter((branch) => branch?.type !== 'null')
    if (branches.length === 1) return branches[0]
  }
  return property
}

function valueTypeOf(type, options) {
  if (type === 'integer' || type === 'number' || type === 'string') return type
  // Liste de valeurs sans type déclaré : on le déduit des valeurs.
  if (options?.length && options.every((option) => typeof option === 'number')) {
    return options.every(Number.isInteger) ? 'integer' : 'number'
  }
  return 'string'
}

function unitOf(description) {
  if (typeof description === 'string' && description.startsWith(UNIT_PREFIX)) {
    return description.slice(UNIT_PREFIX.length)
  }
  return undefined
}

function finiteOrUndefined(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}
