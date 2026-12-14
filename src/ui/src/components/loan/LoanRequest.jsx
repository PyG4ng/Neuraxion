import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { predict } from '../../api.js'
import { explainError } from '../../explain.js'
import { formatTime } from '../../format.js'
import { createRequestTracker } from '../../requests.js'
import { exampleLabel, fieldId, layoutFields } from '../../schema.js'
import { checkField, emptyValues, tidyNumber, ungroupNumber, validateForm, valuesFromExample } from '../../validation.js'
import { prefersReducedMotion } from '../../scene/RiskField.jsx'
import Decision from '../decision/Decision.jsx'
import Analysis, { ANALYSIS_MS, ANALYSIS_OUT_MS } from './Analysis.jsx'
import LoanFile from './LoanFile.jsx'
import Opening from './Opening.jsx'
import RequestError from './RequestError.jsx'

// Erreurs qui disent quelque chose de l'état du système : le voyant est relu aussitôt.
const SERVICE_ERRORS = new Set(['API_UNREACHABLE', 'MODEL_UNAVAILABLE', 'DATABASE_UNAVAILABLE'])
// Pendant la démonstration, le dossier reste affiché ce temps-là avant de partir.
const DEMO_PAUSE_MS = 1400

// Partie Demande de prêt : choisir un dossier (écran 1), le vérifier (écran 2), puis la décision
// de POST /predict (écran 3), ou l'erreur qui l'a empêchée. Le formulaire est construit à partir
// de GET /schema.
// Rien n'est gardé dans le navigateur : ni stockage local, ni cookie, ni saisie automatique.
/**
 * @param {object} props
 * @param {import('react').Ref<{play: (profile: string) => Promise<void>}>} props.ref
 *   play : ouvre un dossier d'exemple puis l'envoie, pour la visite guidée
 * @param {object} props.schema
 * @param {import('../../health.js').Health} props.health
 * @param {() => void} props.onServiceError  relit l'état du système (voyant)
 * @param {() => void} props.onOpenModel
 * @param {() => void} props.onOpenTour  ouvre la visite guidée, depuis l'accueil
 * @param {(prediction: object) => void} props.onPrediction  décision reçue, pour l'historique
 * @param {Record<string, {feedback: 'agree'|'disagree', comment: string|null}>} props.feedbacks  avis et commentaire,
 *   par identifiant d'inférence
 * @param {(inferenceId: string, saved: {feedback: 'agree'|'disagree', comment: string|null}) => void} props.onFeedback
 * @param {{prediction: object}|null} props.reopen  décision à réafficher, demandée depuis le suivi
 * @param {(mood: 'idle'|'approve'|'reject') => void} props.onMood  ambiance du fond animé
 * @param {number} props.home  change à chaque clic sur le logo : retour au choix du dossier
 */
export default function LoanRequest({
  ref,
  schema,
  health,
  onServiceError,
  onOpenModel,
  onOpenTour,
  onPrediction,
  feedbacks,
  onFeedback,
  reopen,
  onMood,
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
  // Verdict déjà révélé de la décision affichée : le fond animé prend sa couleur.
  const [verdict, setVerdict] = useState('idle')
  // Envoi sans décision : {error, details, advice, payload, profile, sentAt}.
  const [failure, setFailure] = useState(null)
  // Champ à atteindre après l'affichage (premier champ en erreur), une fois les facultatifs dépliés.
  const [focusRequest, setFocusRequest] = useState(null)
  const [requests] = useState(createRequestTracker)
  // Change à chaque décision affichée : l'écran 3 repart de zéro, titre au focus.
  const [decisionCount, setDecisionCount] = useState(0)
  // Rideau « Analyse du dossier » pendant l'envoi : {phase, origin, payload}, null sans rideau.
  const [analysis, setAnalysis] = useState(null)

  useEffect(() => {
    if (focusRequest) document.getElementById(fieldId(focusRequest.name))?.focus()
  }, [focusRequest])

  useEffect(() => {
    onMood(screen === 'decision' ? verdict : 'idle')
  }, [screen, verdict])

  // Décision rouverte depuis l'historique : elle revient à l'écran 3 avec son dossier, pour que
  // « Modifier le dossier » montre les valeurs qui l'ont produite.
  // Une demande déjà là au montage de la partie (formulaire rechargé) a déjà été traitée.
  const handledReopen = useRef(reopen)
  useEffect(() => {
    if (!reopen || reopen === handledReopen.current) return
    handledReopen.current = reopen
    const { prediction: reopened } = reopen
    setProfile(reopened.profile)
    setValues(valuesFromExample(fields, reopened.payload))
    setErrors({})
    setOptionalOpen(false)
    forgetPendingRequest()
    showDecision(reopened)
    // Seulement quand une nouvelle demande arrive de l'historique.
  }, [reopen])

  // Clic sur le logo : retour à l'écran 1, comme « Nouvelle demande ». Une demande encore en cours
  // est oubliée. Un clic déjà là au montage de la partie (formulaire rechargé) a déjà été traité.
  const handledHome = useRef(home)
  useEffect(() => {
    if (home === handledHome.current) return
    handledHome.current = home
    backToChoice()
    // Seulement quand le logo est cliqué.
  }, [home])

  useImperativeHandle(ref, () => ({
    async play(chosen) {
      // Une demande déjà partie garde son écran : la visite ne la remplace pas.
      if (sending) return
      openFile(chosen)
      // Si l'utilisateur touche au dossier pendant la pause, la visite n'envoie rien à sa place.
      const opened = requests.start()
      await new Promise((resolve) => setTimeout(resolve, DEMO_PAUSE_MS))
      if (!requests.isCurrent(opened)) return
      const { payload } = validateForm(fields, valuesFromExample(fields, examples[chosen]))
      if (payload !== null) await send(payload, chosen)
    },
  }))

  const fieldNamed = (name) => fields.find((field) => field.name === name)

  // focusTitle vaut false quand un champ en erreur doit recevoir le focus à la place du titre.
  function show(next, focusTitle = true) {
    setScreen(next)
    setMoved(focusTitle)
    window.scrollTo({ top: 0 })
  }

  function showDecision(shown) {
    setPrediction(shown)
    setVerdict('idle')
    setDecisionCount((count) => count + 1)
    show('decision')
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
    setAnalysis(null)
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
    // Ctrl + Entrée répété pendant l'envoi : une seule demande part.
    if (sending) return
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
    // Le rideau part du bouton d'envoi. Sans animations, la décision s'affiche dès la réponse.
    const curtain = !prefersReducedMotion()
    if (curtain) setAnalysis({ phase: 'in', origin: sendOrigin(), payload })
    const started = performance.now()
    let response = null
    let error = null
    try {
      response = await predict(payload)
    } catch (caught) {
      error = caught
    }
    const remaining = ANALYSIS_MS - (performance.now() - started)
    if (curtain && remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining))
    // La saisie a changé pendant l'envoi : cette réponse ne la concerne plus.
    if (!requests.isCurrent(request)) return
    setSending(false)
    if (curtain) {
      // Le rideau se lève sur l'écran suivant, puis disparaît (sauf si un nouvel envoi l'a repris).
      setAnalysis((shown) => shown && { ...shown, phase: 'out' })
      setTimeout(() => setAnalysis((shown) => (shown?.phase === 'out' ? null : shown)), ANALYSIS_OUT_MS)
    }
    if (response) {
      const received = { response, payload, profile: sentProfile, sentAt }
      onPrediction(received)
      showDecision(received)
      return
    }
    if (SERVICE_ERRORS.has(error?.code)) onServiceError()
    const explanation = explainError(error, { fields })
    // Champs du formulaire refusés par l'API (422) : leur message s'affiche sous la saisie, comme
    // ceux du contrôle local. Si le 422 vise aussi un champ que le formulaire ne connaît pas,
    // l'écran d'erreur montre en plus la liste et le conseil de recharger la page.
    const refused = explanation.fieldErrors
    if (Object.keys(refused).length > 0) setErrors((previous) => ({ ...previous, ...refused }))
    if (explanation.formOnly) {
      show('file', false)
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

  return (
    <>
      {renderScreen()}
      {analysis && <Analysis {...analysis} fields={fields} />}
    </>
  )

  function renderScreen() {
    if (screen === 'choice') {
      return (
        <Opening
          examples={examples}
          fields={fields}
          health={health}
          onOpen={openFile}
          onOpenTour={onOpenTour}
          focus={moved}
        />
      )
    }
    if (screen === 'decision') return renderDecision()
    if (screen === 'error') return renderError()
    return renderFile()
  }

  function renderDecision() {
    return (
      <Decision
        key={decisionCount}
        prediction={prediction}
        fields={fields}
        onEdit={backToFile}
        onNew={backToChoice}
        feedback={feedbacks[prediction.response.inference_id]}
        onFeedback={onFeedback}
        onVerdict={setVerdict}
        focus={moved}
      />
    )
  }

  function renderError() {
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
        onOpenModel={onOpenModel}
        focus={moved}
      />
    )
  }

  function renderFile() {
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
}

// Centre du bouton d'envoi affiché, ou de la fenêtre s'il n'y en a pas.
function sendOrigin() {
  const button = document.querySelector('.file-screen button[type="submit"], .error-panel .btn-primary')
  const box = button?.getBoundingClientRect()
  if (!box || box.width === 0) return { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
}

function withError(errors, name, error) {
  const { [name]: _previous, ...others } = errors
  return error ? { ...others, [name]: error } : others
}
