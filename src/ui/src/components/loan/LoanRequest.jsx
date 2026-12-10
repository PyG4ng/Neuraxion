import { useEffect, useRef, useState } from 'react'
import { predict } from '../../api.js'
import { explainError } from '../../explain.js'
import { createRequestTracker } from '../../requests.js'
import { fieldId, layoutFields } from '../../schema.js'
import { checkField, emptyValues, validateForm, valuesFromExample } from '../../validation.js'
import Result from '../Result.jsx'
import LoanFile from './LoanFile.jsx'
import ProfileChoice from './ProfileChoice.jsx'

// Onglet Demande de prêt : choisir un dossier (écran 1), le vérifier (écran 2), puis la décision
// de POST /predict. Le formulaire est construit à partir de GET /schema.
// Rien n'est gardé dans le navigateur : ni stockage local, ni cookie, ni saisie automatique.
export default function LoanRequest({ schema }) {
  const { fields, examples } = schema
  // Écran affiché : choice (choisir un dossier), file (le dossier et sa décision).
  const [screen, setScreen] = useState('choice')
  // Vrai dès que l'utilisateur a changé d'écran : le titre du nouvel écran prend alors le focus.
  const [moved, setMoved] = useState(false)
  // Exemple de départ du dossier, null pour un dossier vierge.
  const [profile, setProfile] = useState(null)
  const [values, setValues] = useState(() => emptyValues(fields))
  const [errors, setErrors] = useState({})
  const [optionalOpen, setOptionalOpen] = useState(false)
  const [sending, setSending] = useState(false)
  // Réponse affichée sous le formulaire : {response}, ou {failure} (erreur expliquée par explain.js),
  // avec focusField quand l'API a refusé des champs du formulaire.
  const [outcome, setOutcome] = useState(null)
  // Champ à atteindre après l'affichage (premier champ en erreur), une fois les facultatifs dépliés.
  const [focusRequest, setFocusRequest] = useState(null)
  const [requests] = useState(createRequestTracker)
  const resultRef = useRef(null)

  useEffect(() => {
    if (focusRequest) document.getElementById(fieldId(focusRequest.name))?.focus()
  }, [focusRequest])

  // Une réponse arrivée prend le focus : la page défile jusqu'à elle, et un lecteur d'écran la lit.
  useEffect(() => {
    if (outcome && !outcome.focusField) resultRef.current?.focus()
  }, [outcome])

  const fieldNamed = (name) => fields.find((field) => field.name === name)

  function updateValue(name, text) {
    setValues((previous) => ({ ...previous, [name]: text }))
    // Un champ déjà signalé est revérifié à chaque saisie : le message part dès que c'est corrigé.
    if (errors[name]) setErrors((previous) => withError(previous, name, checkField(fieldNamed(name), text).error))
    // La réponse affichée ne correspond plus à la saisie.
    setOutcome(null)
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
    setErrors((previous) => withError(previous, name, checkField(fieldNamed(name), values[name]).error))
  }

  function openFile(chosen) {
    setProfile(chosen)
    setValues(chosen === null ? emptyValues(fields) : valuesFromExample(fields, examples[chosen]))
    setErrors({})
    setOptionalOpen(false)
    setOutcome(null)
    forgetPendingRequest()
    setScreen('file')
    setMoved(true)
  }

  function backToChoice() {
    forgetPendingRequest()
    setOutcome(null)
    setScreen('choice')
    setMoved(true)
  }

  function clearForm() {
    setValues(emptyValues(fields))
    setErrors({})
    setOutcome(null)
    forgetPendingRequest()
  }

  // Le premier champ en erreur, dans l'ordre de l'écran, reçoit le focus ; s'il est facultatif,
  // les champs facultatifs se déplient d'abord.
  function focusFirstError(found) {
    const first = layoutFields(fields).order.find((field) => found[field.name])
    if (!first) return null
    if (!first.required) setOptionalOpen(true)
    setFocusRequest({ name: first.name })
    return first
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const { payload, errors: found } = validateForm(fields, values)
    setErrors(found)
    setOutcome(null)
    if (payload === null) {
      focusFirstError(found)
      return
    }
    const request = requests.start()
    setSending(true)
    let result
    try {
      result = { response: await predict(payload) }
    } catch (error) {
      result = { failure: explainError(error, { fields }) }
    }
    // La saisie a changé pendant l'envoi : cette réponse ne la concerne plus.
    if (!requests.isCurrent(request)) return
    // Champs refusés par l'API (422) : leur message s'affiche sous la saisie, comme ceux du contrôle local.
    const refused = result.failure?.fieldErrors ?? {}
    if (Object.keys(refused).length > 0) setErrors((previous) => ({ ...previous, ...refused }))
    const first = focusFirstError(refused)
    setOutcome(first ? { ...result, focusField: first.name } : result)
    setSending(false)
  }

  if (screen === 'choice') {
    return <ProfileChoice examples={examples} fieldCount={fields.length} onOpen={openFile} focus={moved} />
  }

  return (
    <>
      <LoanFile
        fields={fields}
        profile={profile}
        values={values}
        errors={errors}
        sending={sending}
        optionalOpen={optionalOpen}
        onToggleOptional={setOptionalOpen}
        onChange={updateValue}
        onBlur={checkOnLeave}
        onSubmit={handleSubmit}
        onClear={clearForm}
        onBack={backToChoice}
        focus={moved}
      />
      {outcome && (
        <div className="legacy">
          <Result outcome={outcome} ref={resultRef} />
        </div>
      )}
    </>
  )
}

function withError(errors, name, error) {
  const { [name]: _previous, ...others } = errors
  return error ? { ...others, [name]: error } : others
}
