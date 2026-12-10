import { useEffect, useRef, useState } from 'react'
import { predict } from '../../api.js'
import { explainError } from '../../explain.js'
import { createRequestTracker } from '../../requests.js'
import { exampleLabel, fieldId } from '../../schema.js'
import { checkField, emptyValues, validateForm, valuesFromExample } from '../../validation.js'
import FieldInput from '../FieldInput.jsx'
import Result from '../Result.jsx'
import { ArrowLeft } from '../icons.jsx'
import ProfileChoice from './ProfileChoice.jsx'

// Onglet Demande de prêt : le formulaire construit à partir de GET /schema, envoyé à POST /predict.
// Rien n'est gardé dans le navigateur : ni stockage local, ni cookie, ni saisie automatique.
export default function LoanRequest({ schema }) {
  const { fields, examples } = schema
  // Écran affiché : choice (choisir un dossier), file (le dossier et sa décision).
  const [screen, setScreen] = useState('choice')
  // Vrai dès que l'utilisateur a changé d'écran : le titre du nouvel écran prend alors le focus.
  const [moved, setMoved] = useState(false)
  const [values, setValues] = useState(() => emptyValues(fields))
  const [errors, setErrors] = useState({})
  const [sending, setSending] = useState(false)
  // Réponse affichée sous le formulaire : {response}, ou {failure} (erreur expliquée par explain.js),
  // avec focusField quand l'API a refusé des champs du formulaire.
  const [outcome, setOutcome] = useState(null)
  const [requests] = useState(createRequestTracker)
  const resultRef = useRef(null)

  // Une réponse arrivée prend le focus : la page défile jusqu'à elle, et un lecteur d'écran la lit.
  // Si l'API a refusé des champs, le focus va au premier, dont le message est sous la saisie.
  useEffect(() => {
    if (!outcome) return
    const target = outcome.focusField ? document.getElementById(fieldId(outcome.focusField)) : resultRef.current
    target?.focus()
  }, [outcome])

  const fieldNamed = (name) => fields.find((field) => field.name === name)
  const errorCount = Object.keys(errors).length

  function updateValue(name, text) {
    setValues((previous) => ({ ...previous, [name]: text }))
    // Un champ déjà signalé est revérifié à chaque frappe : le message part dès que c'est corrigé.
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

  function openFile(profile) {
    setValues(profile === null ? emptyValues(fields) : valuesFromExample(fields, examples[profile]))
    setErrors({})
    setOutcome(null)
    forgetPendingRequest()
    setScreen('file')
    setMoved(true)
  }

  function backToChoice() {
    forgetPendingRequest()
    setScreen('choice')
    setMoved(true)
  }

  function clearForm() {
    setValues(emptyValues(fields))
    setErrors({})
    setOutcome(null)
    forgetPendingRequest()
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const { payload, errors: found } = validateForm(fields, values)
    setErrors(found)
    setOutcome(null)
    if (payload === null) {
      const first = fields.find((field) => found[field.name])
      document.getElementById(fieldId(first.name))?.focus()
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
    const first = fields.find((field) => refused[field.name])
    if (first) setErrors((previous) => ({ ...previous, ...refused }))
    setOutcome(first ? { ...result, focusField: first.name } : result)
    setSending(false)
  }

  if (screen === 'choice') {
    return <ProfileChoice examples={examples} fieldCount={fields.length} onOpen={openFile} focus={moved} />
  }

  return (
    <div className="legacy screen">
      <button type="button" className="back-link" onClick={backToChoice}>
        <ArrowLeft />
        Changer de dossier
      </button>
      <form className="card" onSubmit={handleSubmit} noValidate autoComplete="off" aria-labelledby="titre-demande">
        <h2 id="titre-demande">Demande de prêt</h2>
        <p className="muted">Tous les champs sont obligatoires, sauf mention « facultatif ».</p>
        <div className="fields">
          {fields.map((field) => (
            <FieldInput
              key={field.name}
              field={field}
              value={values[field.name] ?? ''}
              error={errors[field.name]}
              onChange={updateValue}
              onBlur={checkOnLeave}
            />
          ))}
        </div>
        {errorCount > 0 && (
          <p className="form-summary" role="alert">
            {errorCount === 1 ? '1 champ à corriger' : `${errorCount} champs à corriger`} avant l'envoi.
          </p>
        )}
        <div className="buttons">
          <button type="submit" disabled={sending}>
            {sending ? 'Envoi en cours…' : 'Estimer le risque'}
          </button>
          <button type="button" className="secondary" onClick={clearForm}>
            Effacer
          </button>
        </div>
      </form>

      {outcome && <Result outcome={outcome} ref={resultRef} />}
    </div>
  )
}

function withError(errors, name, error) {
  const { [name]: _previous, ...others } = errors
  return error ? { ...others, [name]: error } : others
}
