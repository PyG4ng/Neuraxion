// Textes de la carte de résultat (src/ui/src/explain.js) : décision expliquée, erreurs de l'API.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { explainDecision, explainError, formatPercentPair } from '../src/explain.js'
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

test('risque de défaut faible : des mots simples, sans « prêt accordé », avec le risque estimé et le seuil', () => {
  const decision = explainDecision(RESPONSE)
  assert.equal(decision.approved, true)
  assert.equal(decision.title, 'Risque de défaut faible')
  assert.equal(plain(decision.probability), '9,10 %')
  assert.equal(plain(decision.threshold), '38 %')
  assert.equal(plain(decision.reason), 'Le risque estimé est sous le seuil de 38 %.')
  assert.equal(decision.inferenceId, RESPONSE.inference_id)
  assert.equal(decision.createdAt.toISOString(), '2026-11-27T09:15:42.120Z')
})

test('risque de défaut élevé : probabilité au-dessus du seuil, ou égale au seuil', () => {
  const above = explainDecision({
    ...RESPONSE,
    default_probability: 0.708,
    decision: 'reject',
    decision_threshold: 0.31,
  })
  assert.equal(above.approved, false)
  assert.equal(above.title, 'Risque de défaut élevé')
  assert.equal(plain(above.probability), '70,80 %')
  assert.equal(plain(above.reason), 'Le risque estimé atteint ou dépasse le seuil de 31 %.')

  const equal = explainDecision({ ...RESPONSE, default_probability: 0.38, decision: 'reject' })
  assert.equal(plain(equal.probability), '38,00 %')
  assert.equal(plain(equal.reason), 'Le risque estimé atteint ou dépasse le seuil de 38 %.')
})

test('le verdict vient de la décision de l’API, pas d’un calcul de l’interface', () => {
  // Réponse que checkPrediction aurait refusée : explainDecision ne la corrige pas.
  const decision = explainDecision({ ...RESPONSE, decision: 'reject' })
  assert.equal(decision.approved, false)
  assert.equal(decision.title, 'Risque de défaut élevé')
})

test('deux valeurs proches ne s’affichent jamais pareil : assez de décimales pour les départager', () => {
  const pair = (probability, threshold) => {
    const texts = formatPercentPair(probability, threshold)
    return [plain(texts.probability), plain(texts.threshold)]
  }
  assert.deepEqual(pair(0.091, 0.38), ['9,10 %', '38 %'])
  // La troisième décimale ne sort que s’il la faut : sans elle, 30,996 % s’écrirait « 31,00 % ».
  assert.deepEqual(pair(0.3096, 0.31), ['30,96 %', '31 %'])
  assert.deepEqual(pair(0.30996, 0.31), ['30,996 %', '31 %'])
  assert.deepEqual(pair(0.30961, 0.30962), ['30,961 %', '30,962 %'])
  assert.deepEqual(pair(0.31, 0.31), ['31,00 %', '31 %'])
  // Trop proches pour quatre décimales : arrondies telles quelles, jamais déplacées ni hors de 0 à 100 %.
  assert.deepEqual(pair(0.3099999, 0.31), ['31,00 %', '31 %'])
  assert.deepEqual(pair(0, 0.0000001), ['0,00 %', '0 %'])
  assert.deepEqual(pair(1, 0.9999999), ['100,00 %', '100 %'])
})

test('identifiant ou date absents de la réponse : rien d’inventé', () => {
  const decision = explainDecision({ ...RESPONSE, inference_id: undefined, created_at: 'hier' })
  assert.equal(decision.inferenceId, null)
  assert.equal(decision.createdAt, null)
  assert.equal(explainDecision({ ...RESPONSE, inference_id: '' }).inferenceId, null)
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
  // Le message reste sous Montant demandé, et l'écran d'erreur montre aussi la liste et le conseil (U2).
  assert.match(explanation.advice, /rechargez la page/)
  assert.equal(explanation.formOnly, false)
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
  // Toutes les erreurs portent sur le formulaire : la saisie suffit, pas d'écran d'erreur.
  assert.equal(explanation.formOnly, true)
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
  assert.equal(explanation.formOnly, false)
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
    assert.equal(explanation.formOnly, false, code)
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

test('422 dont le champ inconnu n’est pas le premier : les champs du formulaire gardent leur message, l’écran d’erreur s’affiche', () => {
  const error = new ApiError({
    status: 422,
    code: 'VALIDATION_ERROR',
    detail: 'La demande a été refusée : 3 champs ne respectent pas le contrat.',
    errors: [
      { field: 'dti', message: 'doit être inférieur ou égal à 100' },
      { field: 'loan_amnt', message: 'doit être supérieur ou égal à 500' },
      { field: 'nickname', message: 'champ inconnu' },
    ],
  })
  const explanation = explainError(error, { fields: FIELDS })
  assert.deepEqual(explanation.fieldErrors, {
    dti: 'doit être inférieur ou égal à 100',
    loan_amnt: 'doit être supérieur ou égal à 500',
  })
  assert.equal(explanation.details.length, 3)
  assert.deepEqual(explanation.details[2], { label: 'nickname', message: 'champ inconnu' })
  assert.equal(explanation.formOnly, false)
  assert.match(explanation.advice, /rechargez la page/)
})

test('422 sans liste de champs : ni message sous un champ, ni formulaire seul en cause', () => {
  const explanation = explainError(
    new ApiError({ status: 422, code: 'VALIDATION_ERROR', detail: 'Refusée.', errors: null }),
    { fields: FIELDS },
  )
  assert.deepEqual(explanation.fieldErrors, {})
  assert.equal(explanation.formOnly, false)
  assert.match(explanation.advice, /rechargez la page/)
})
