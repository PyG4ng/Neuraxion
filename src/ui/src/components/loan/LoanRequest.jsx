import { useEffect, useRef, useState } from 'react'
import { predict } from '../../api.js'
import { explainError } from '../../explain.js'
import { formatTime } from '../../format.js'
import { createRequestTracker } from '../../requests.js'
import { exampleLabel, fieldId, layoutFields } from '../../schema.js'
import { checkField, emptyValues, tidyNumber, ungroupNumber, validateForm, valuesFromExample } from '../../validation.js'
import Decision from '../decision/Decision.jsx'
import LoanFile from './LoanFile.jsx'
import ProfileChoice from './ProfileChoice.jsx'
import RequestError from './RequestError.jsx'

// Erreurs qui disent quelque chose de l'état du système : le voyant est relu aussitôt.
const SERVICE_ERRORS = new Set(['API_UNREACHABLE', 'MODEL_UNAVAILABLE', 'DATABASE_UNAVAILABLE'])

// Onglet Demande de prêt : choisir un dossier (écran 1), le vérifier (écran 2), puis la décision
// de POST /predict (écran 3), ou l'erreur qui l'a empêchée. Le formulaire est construit à partir
// de GET /schema.
// Rien n'est gardé dans le navigateur : ni stockage local, ni cookie, ni saisie automatique.
/**
 * @param {object} props
 * @param {object} props.schema
 * @param {() => void} props.onServiceError  relit l'état du système (voyant)
 * @param {() => void} props.onOpenTraining
 * @param {(prediction: object) => void} props.onPrediction  décision reçue, pour l'historique
 * @param {Record<string, {feedback: 'agree'|'disagree', comment: string|null}>} props.feedbacks  avis et commentaire,
 *   par identifiant d'inférence
 * @param {(inferenceId: string, saved: {feedback: 'agree'|'disagree', comment: string|null}) => void} props.onFeedback
 * @param {{prediction: object}|null} props.reopen  décision à réafficher, demandée depuis la frise
 * @param {number} props.home  change à chaque clic sur le logo : retour au choix du dossier
 */
export default function LoanRequest({
  schema,
  onServiceError,
  onOpenTraining,
  onPrediction,
  feedbacks,
  onFeedback,
  reopen,
  home,
}) {
  const { fields, examples } = schema
  // Écran affiché : choice (choisir un dossier), file (le dossier), decision (la décision),
  // error (aucune décision renvoyée).
  const [screen, setScreen] = useState('choice')
  // Vrai dès que l'utilisateur a changé d'écran : le titre du nouvel écran prend alors le focus.
  const [moved, setMoved] = useState(false)
  // Exemple de départ du dossier, null pour un dossier vierge.
  const [profile, setProfile] = useState(null)
  const [values, setValues] = useState(() => emptyValues(fields))
  const [errors, setErrors] = useState({})
  const [optionalOpen, setOptionalOpen] = useState(false)
  const [sending, setSending] = useState(false)
  // Décision affichée à l'écran 3 (voir Prediction dans Decision.jsx).
  const [prediction, setPrediction] = useState(null)
  // Envoi sans décision : {error, details, payload, profile, sentAt}.
  const [failure, setFailure] = useState(null)
  // Champ à atteindre après l'affichage (premier champ en erreur), une fois les facultatifs dépliés.
  const [focusRequest, setFocusRequest] = useState(null)
  const [requests] = useState(createRequestTracker)
  // Change à chaque décision rouverte : l'écran 3 repart de zéro, onglets fermés et titre au focus.
  const [reopenCount, setReopenCount] = useState(0)

  useEffect(() => {
    if (focusRequest) document.getElementById(fieldId(focusRequest.name))?.focus()
  }, [focusRequest])

  // Décision rouverte depuis la frise : elle revient à l'écran 3 avec son dossier, pour que
  // « Modifier le dossier » montre les valeurs qui l'ont produite.
  // Une demande déjà là au montage de l'onglet (formulaire rechargé) a déjà été traitée.
  const handledReopen = useRef(reopen)
  useEffect(() => {
    if (!reopen || reopen === handledReopen.current) return
    handledReopen.current = reopen
    const { prediction: reopened } = reopen
    setPrediction(reopened)
    setProfile(reopened.profile)
    setValues(valuesFromExample(fields, reopened.payload))
    setErrors({})
    setOptionalOpen(false)
    forgetPendingRequest()
    setReopenCount((count) => count + 1)
    show('decision')
    // Seulement quand une nouvelle demande arrive de la frise.
  }, [reopen])

  // Clic sur le logo : retour à l'écran 1, comme « Nouvelle demande ». Une demande encore en cours
  // est oubliée. Un clic déjà là au montage de l'onglet (formulaire rechargé) a déjà été traité.
  const handledHome = useRef(home)
  useEffect(() => {
    if (home === handledHome.current) return
    handledHome.current = home
    backToChoice()
    // Seulement quand le logo est cliqué.
  }, [home])

  const fieldNamed = (name) => fields.find((field) => field.name === name)

  // focusTitle vaut false quand un champ en erreur doit recevoir le focus à la place du titre.
  function show(next, focusTitle = true) {
    setScreen(next)
    setMoved(focusTitle)
  }

  function updateValue(name, text) {
    setValues((previous) => ({ ...previous, [name]: text }))
    // Un champ déjà signalé est revérifié à chaque saisie : le message part dès que c'est corrigé.
    if (errors[name]) setErrors((previous) => withError(previous, name, checkField(fieldNamed(name), text).error))
    forgetPendingRequest()
  }

  function forgetPendingRequest() {
    // Une demande encore en cours ne correspond plus à la saisie : sa réponse sera ignorée.
    requests.invalidate()
    setSending(false)
  }

  function checkOnLeave(name) {
    // Un champ vide n'est signalé qu'à l'envoi, pour ne pas gêner pendant la saisie.
    if ((values[name] ?? '').trim() === '') return
    const field = fieldNamed(name)
    setErrors((previous) => withError(previous, name, checkField(field, values[name]).error))
    // Un nombre accepté est réécrit à la française (« 6000 » devient « 6 000 ») : la valeur ne
    // change pas, donc une demande en cours reste valable.
    setValues((previous) => {
      const tidy = tidyNumber(field, previous[name])
      return tidy === previous[name] ? previous : { ...previous, [name]: tidy }
    })
  }

  // En entrant dans un champ numérique, ses espaces disparaissent (« 60 000 » devient « 60000 ») :
  // on peut effacer ou ajouter un chiffre sans créer d'espace mal placée. La valeur ne change pas.
  function ungroupOnEnter(name) {
    const field = fieldNamed(name)
    setValues((previous) => {
      const plain = ungroupNumber(field, previous[name])
      return plain === previous[name] ? previous : { ...previous, [name]: plain }
    })
  }

  function openFile(chosen) {
    setProfile(chosen)
    setValues(chosen === null ? emptyValues(fields) : valuesFromExample(fields, examples[chosen]))
    setErrors({})
    setOptionalOpen(false)
    forgetPendingRequest()
    show('file')
  }

  function backToChoice() {
    forgetPendingRequest()
    show('choice')
  }

  function backToFile() {
    forgetPendingRequest()
    show('file')
  }

  function clearForm() {
    setValues(emptyValues(fields))
    setErrors({})
    forgetPendingRequest()
  }

  // Le premier champ en erreur, dans l'ordre de l'écran, reçoit le focus ; s'il est facultatif,
  // les champs facultatifs se déplient d'abord.
  function focusFirstError(found) {
    const first = layoutFields(fields).order.find((field) => found[field.name])
    if (!first) return
    if (!first.required) setOptionalOpen(true)
    setFocusRequest({ name: first.name })
  }

  function handleSubmit(event) {
    event.preventDefault()
    const { payload, errors: found } = validateForm(fields, values)
    setErrors(found)
    if (payload === null) {
      focusFirstError(found)
      return
    }
    send(payload, profile)
  }

  async function send(payload, sentProfile) {
    const request = requests.start()
    const sentAt = new Date()
    setSending(true)
    let response = null
    let error = null
    try {
      response = await predict(payload)
    } catch (caught) {
      error = caught
    }
    // La saisie a changé pendant l'envoi : cette réponse ne la concerne plus.
    if (!requests.isCurrent(request)) return
    setSending(false)
    if (response) {
      const received = { response, payload, profile: sentProfile, sentAt }
      setPrediction(received)
      onPrediction(received)
      show('decision')
      return
    }
    if (SERVICE_ERRORS.has(error?.code)) onServiceError()
    const explanation = explainError(error, { fields })
    // Champs du formulaire refusés par l'API (422) : leur message s'affiche sous la saisie, comme
    // ceux du contrôle local (A4). Si le 422 vise aussi un champ que le formulaire ne connaît pas,
    // l'écran d'erreur montre en plus la liste et le conseil de recharger la page (U2).
    const refused = explanation.fieldErrors
    if (Object.keys(refused).length > 0) setErrors((previous) => ({ ...previous, ...refused }))
    if (explanation.formOnly) {
      if (screen !== 'file') show('file', false)
      focusFirstError(refused)
      return
    }
    // Le conseil n'est affiché que pour un 422 : pour les autres erreurs, le message de l'API ou
    // de http.js dit déjà quoi faire.
    setFailure({
      error,
      details: explanation.details,
      advice: error?.code === 'VALIDATION_ERROR' ? explanation.advice : '',
      payload,
      profile: sentProfile,
      sentAt,
    })
    show('error')
  }

  if (screen === 'choice') {
    return <ProfileChoice examples={examples} fieldCount={fields.length} onOpen={openFile} focus={moved} />
  }

  if (screen === 'decision') {
    return (
      <Decision
        key={reopenCount}
        prediction={prediction}
        fields={fields}
        onEdit={backToFile}
        onNew={backToChoice}
        feedback={feedbacks[prediction.response.inference_id]}
        onFeedback={onFeedback}
        focus={moved}
      />
    )
  }

  if (screen === 'error') {
    return (
      <RequestError
        error={failure.error}
        details={failure.details}
        advice={failure.advice}
        fileName={failure.profile === null ? 'Nouveau dossier' : `Dossier ${exampleLabel(failure.profile)}`}
        sentTime={formatTime(failure.sentAt)}
        sending={sending}
        onRetry={() => send(failure.payload, failure.profile)}
        onEdit={backToFile}
        onNew={backToChoice}
        onOpenTraining={onOpenTraining}
        focus={moved}
      />
    )
  }

  return (
    <LoanFile
      fields={fields}
      profile={profile}
      values={values}
      errors={errors}
      sending={sending}
      optionalOpen={optionalOpen}
      onToggleOptional={setOptionalOpen}
      onChange={updateValue}
      onFocus={ungroupOnEnter}
      onBlur={checkOnLeave}
      onSubmit={handleSubmit}
      onClear={clearForm}
      onBack={backToChoice}
      focus={moved}
    />
  )
}

function withError(errors, name, error) {
  const { [name]: _previous, ...others } = errors
  return error ? { ...others, [name]: error } : others
}
