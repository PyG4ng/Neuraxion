// Textes de la carte de résultat (src/ui/src/explain.js) : décision expliquée, erreurs de l'API.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { explainDecision, explainError, formatDateTime, formatPercentPair } from '../src/explain.js'
import { ApiError } from '../src/http.js'

// Intl met une espace insécable fine avant « % » : les textes sont comparés avec des espaces simples.
const plain = (text) => text.replace(/\s/g, ' ')

const FIELDS = [
  { name: 'loan_amnt', label: 'Montant demandé' },
  { name: 'dti', label: "Taux d'endettement" },
]
const RESPONSE = {
  inference_id: '6f1c2a7e-3b4d-4c8a-9e21-5d7f0a1b2c3d',
  created_at: '2026-11-27T10:15:42.120000+01:00',
  default_probability: 0.091,
  decision: 'approve',
  decision_threshold: 0.38,
  model_name: 'credit-default',
  model_version: '1',
}

test('prêt accordé : probabilité sous le seuil, repères de la jauge, enregistrement', () => {
  const decision = explainDecision(RESPONSE, { timeZone: 'Europe/Paris' })
  assert.equal(decision.approved, true)
  assert.equal(decision.title, 'Prêt accordé')
  assert.equal(plain(decision.probability), '9,1 %')
  assert.equal(plain(decision.threshold), '38 %')
  assert.equal(decision.reason, 'La probabilité de défaut reste sous le seuil : le prêt est accordé.')
  assert.deepEqual(decision.gauge, { probability: 9.1, threshold: 38 })
  assert.equal(decision.inferenceId, RESPONSE.inference_id)
  assert.equal(plain(decision.recordedAt), '27 novembre 2026 à 10:15:42')
})

test('prêt refusé : probabilité au-dessus du seuil, ou égale au seuil', () => {
  const above = explainDecision({ ...RESPONSE, default_probability: 0.606, decision: 'reject' })
  assert.equal(above.title, 'Prêt refusé')
  assert.equal(above.reason, 'La probabilité de défaut dépasse le seuil : le prêt est refusé.')
  assert.equal(plain(above.probability), '60,6 %')

  const equal = explainDecision({ ...RESPONSE, default_probability: 0.38, decision: 'reject' })
  assert.equal(equal.reason, 'La probabilité de défaut atteint le seuil : le prêt est refusé.')
  assert.equal(plain(equal.probability), '38 %')
  assert.equal(plain(equal.threshold), '38 %')
})

test('deux valeurs proches ne s’affichent jamais pareil : assez de décimales pour les départager', () => {
  const pair = (probability, threshold) => {
    const texts = formatPercentPair(probability, threshold)
    return [plain(texts.probability), plain(texts.threshold)]
  }
  assert.deepEqual(pair(0.091, 0.38), ['9,1 %', '38 %'])
  // Avec une décimale, les deux donneraient « 31 % ».
  assert.deepEqual(pair(0.3096, 0.31), ['30,96 %', '31 %'])
  assert.deepEqual(pair(0.30961, 0.30962), ['30,961 %', '30,962 %'])
  assert.deepEqual(pair(0.31, 0.31), ['31 %', '31 %'])
})

test('identifiant ou date absents de la réponse : rien d’inventé', () => {
  const decision = explainDecision({ ...RESPONSE, inference_id: undefined, created_at: 'hier' })
  assert.equal(decision.inferenceId, null)
  assert.equal(decision.recordedAt, null)
})

test('date de l’API : microsecondes de Python acceptées, date illisible ignorée', () => {
  assert.equal(plain(formatDateTime('2026-12-10T00:15:42.120000Z', 'UTC')), '10 décembre 2026 à 00:15:42')
  assert.equal(plain(formatDateTime('2026-12-10T00:15:42+00:00', 'UTC')), '10 décembre 2026 à 00:15:42')
  assert.equal(formatDateTime('pas une date'), null)
  assert.equal(formatDateTime(undefined), null)
})

test("API injoignable : « L'API ne répond pas », et la saisie n'est pas en cause", () => {
  const error = new ApiError({ status: 0, code: 'API_UNREACHABLE', detail: "L'API ne répond pas." })
  const sending = explainError(error, { fields: FIELDS })
  assert.equal(sending.title, "L'API ne répond pas")
  assert.match(sending.message, /arrêté, ou il est encore en train de démarrer/)
  assert.match(sending.advice, /^La saisie n'est pas en cause : /)
  assert.match(sending.advice, /renvoyez la demande/)

  // Au chargement du formulaire, il n'y a pas encore de saisie.
  const loading = explainError(error, { during: 'schema' })
  assert.equal(loading.title, "L'API ne répond pas")
  assert.doesNotMatch(loading.advice, /saisie/)
  assert.match(loading.advice, /réessayez/)
})

test('422 : le message d’un champ du formulaire va sous ce champ, un champ inconnu est listé à part', () => {
  const error = new ApiError({
    status: 422,
    code: 'VALIDATION_ERROR',
    detail: 'La demande a été refusée : 2 champs ne respectent pas le contrat.',
    errors: [
      { field: 'loan_amnt', message: 'doit être supérieur ou égal à 500' },
      { field: 'nickname', message: 'champ inconnu' },
    ],
  })
  const explanation = explainError(error, { fields: FIELDS })
  assert.equal(explanation.title, "Des valeurs sont refusées par l'API")
  assert.equal(explanation.message, "L'API a refusé la demande : 2 champs ne respectent pas le contrat de données.")
  assert.deepEqual(explanation.fieldErrors, { loan_amnt: 'doit être supérieur ou égal à 500' })
  assert.deepEqual(explanation.details, [
    { label: 'Montant demandé', message: 'doit être supérieur ou égal à 500' },
    { label: 'nickname', message: 'champ inconnu' },
  ])
  // Un champ que le formulaire ne connaît pas : le contrat de l'API a changé depuis son chargement.
  assert.match(explanation.advice, /rechargez la page/)
})

test('422 sur des champs du formulaire seulement : corriger les champs signalés', () => {
  const error = new ApiError({
    status: 422,
    code: 'VALIDATION_ERROR',
    detail: 'La demande a été refusée : un champ ne respecte pas le contrat.',
    errors: [{ field: 'dti', message: 'doit être inférieur ou égal à 100' }],
  })
  const explanation = explainError(error, { fields: FIELDS })
  assert.equal(explanation.message, "L'API a refusé la demande : un champ ne respecte pas le contrat de données.")
  assert.deepEqual(explanation.fieldErrors, { dti: 'doit être inférieur ou égal à 100' })
  assert.equal(explanation.advice, 'Corrigez les champs signalés, puis renvoyez la demande.')
})

test('422 sur le corps entier : nommé « Corps de la demande », sans champ du formulaire en erreur', () => {
  const error = new ApiError({
    status: 422,
    code: 'VALIDATION_ERROR',
    detail: "La demande a été refusée : le corps de la requête n'est pas un objet JSON valide.",
    errors: [{ field: 'corps', message: 'JSON invalide' }],
  })
  const explanation = explainError(error, { fields: FIELDS })
  assert.deepEqual(explanation.details, [{ label: 'Corps de la demande', message: 'JSON invalide' }])
  assert.deepEqual(explanation.fieldErrors, {})
  assert.match(explanation.advice, /rechargez la page/)
})

test('503 sans modèle, 503 sans base, 500 : un titre par code, et la saisie hors de cause', () => {
  const cases = [
    ['MODEL_UNAVAILABLE', 503, "Aucun modèle n'est en service"],
    ['DATABASE_UNAVAILABLE', 503, 'La base de données ne répond pas'],
    ['INTERNAL_ERROR', 500, "Erreur interne de l'API"],
  ]
  for (const [code, status, title] of cases) {
    const explanation = explainError(new ApiError({ status, code, detail: 'Texte de l’API.' }), { fields: FIELDS })
    assert.equal(explanation.title, title, code)
    assert.match(explanation.advice, /^La saisie n'est pas en cause/, code)
    assert.deepEqual(explanation.fieldErrors, {}, code)
    assert.deepEqual(explanation.details, [], code)
  }
})

test('le texte suit code, et non detail : seul le detail d’une erreur interne est repris', () => {
  const model = (detail) => explainError(new ApiError({ status: 503, code: 'MODEL_UNAVAILABLE', detail }))
  assert.deepEqual(model('Une formulation.'), model('Une autre formulation.'))

  const detail = "Le modèle n'a pas pu calculer la prédiction. Le détail est dans les logs du backend."
  const internal = explainError(new ApiError({ status: 500, code: 'INTERNAL_ERROR', detail }))
  assert.equal(internal.message, detail)
})

test('réponse inattendue : décision inexploitable, ou statut cité', () => {
  const unusable = explainError(new ApiError({ status: 200, code: 'UNEXPECTED_RESPONSE', detail: '...' }))
  assert.equal(unusable.title, "Réponse inattendue de l'API")
  assert.match(unusable.message, /sans décision exploitable/)

  const notFound = explainError(new ApiError({ status: 404, code: 'UNEXPECTED_RESPONSE', detail: '...' }))
  assert.match(notFound.message, /statut 404/)
  assert.match(notFound.advice, /^Rechargez la page/)
})

test('code non prévu ou erreur hors de l’API : le message reçu est affiché tel quel', () => {
  const route = explainError(
    new ApiError({ status: 404, code: 'NOT_FOUND', detail: 'Route inconnue. La liste des routes est dans /docs.' }),
  )
  assert.equal(route.title, "La demande n'a pas abouti")
  assert.equal(route.message, 'Route inconnue. La liste des routes est dans /docs.')

  const schema = explainError(new Error("Le schéma reçu de l'API ne décrit aucun champ."), { during: 'schema' })
  assert.equal(schema.title, 'Erreur inattendue')
  assert.equal(schema.message, "Le schéma reçu de l'API ne décrit aucun champ.")
  assert.equal(explainError(undefined).message, 'Erreur inconnue.')
})
