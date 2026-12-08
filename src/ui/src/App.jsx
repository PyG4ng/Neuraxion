import { useEffect, useState } from 'react'
import { getSchema, predict, SIMULATED } from './api.js'
import FieldInput from './components/FieldInput.jsx'
import Result from './components/Result.jsx'
import { createRequestTracker } from './requests.js'
import { exampleLabel, fieldId, parseFields } from './schema.js'
import { checkField, emptyValues, validateForm, valuesFromExample } from './validation.js'

// Page unique : le formulaire est construit à partir de GET /schema, puis envoyé à POST /predict.
// Rien n'est gardé dans le navigateur : ni stockage local, ni cookie, ni saisie automatique.
export default function App() {
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [form, setForm] = useState({ status: 'loading' })
  const [values, setValues] = useState({})
  const [errors, setErrors] = useState({})
  const [sending, setSending] = useState(false)
  const [outcome, setOutcome] = useState(null)
  const [requests] = useState(createRequestTracker)

  useEffect(() => {
    let current = true
    getSchema()
      .then((response) => {
        const fields = parseFields(response.request_schema)
        if (!current) return
        setForm({
          status: 'ready',
          fields,
          examples: response.examples ?? {},
          contractVersion: response.contract_version,
        })
        setValues(emptyValues(fields))
      })
      .catch((error) => {
        if (current) setForm({ status: 'error', message: error.message })
      })
    return () => {
      current = false
    }
  }, [loadAttempt])

  if (form.status === 'loading') {
    return (
      <Page>
        <p className="card status">Chargement du formulaire…</p>
      </Page>
    )
  }

  if (form.status === 'error') {
    return (
      <Page>
        <div className="card result result-failed" role="alert">
          <h2>Le formulaire n'a pas pu être chargé</h2>
          <p>{form.message}</p>
          <button
            type="button"
            onClick={() => {
              setForm({ status: 'loading' })
              setLoadAttempt((attempt) => attempt + 1)
            }}
          >
            Réessayer
          </button>
        </div>
      </Page>
    )
  }

  const { fields, examples, contractVersion } = form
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

  function fillExample(profile) {
    setValues(valuesFromExample(fields, examples[profile]))
    setErrors({})
    setOutcome(null)
    forgetPendingRequest()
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
      result = { error }
    }
    // La saisie a changé pendant l'envoi : cette réponse ne la concerne plus.
    if (!requests.isCurrent(request)) return
    setOutcome(result)
    setSending(false)
  }

  return (
    <Page contractVersion={contractVersion}>
      {Object.keys(examples).length > 0 && (
        <section className="card" aria-labelledby="titre-exemples">
          <h2 id="titre-exemples">Partir d'un exemple</h2>
          <p className="muted">Chaque bouton remplit le formulaire avec une demande complète, fournie par l'API.</p>
          <div className="buttons">
            {Object.keys(examples).map((profile) => (
              <button key={profile} type="button" className="secondary" onClick={() => fillExample(profile)}>
                {exampleLabel(profile)}
              </button>
            ))}
          </div>
        </section>
      )}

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

      {outcome && <Result outcome={outcome} />}
    </Page>
  )
}

function Page({ children, contractVersion }) {
  return (
    <>
      <header className="header">
        <div className="container">
          <p className="brand">Neuraxion</p>
          <h1>Estimer le risque d'un prêt</h1>
          <p className="lead">Prêt LendingClub de 36 mois : probabilité de défaut et décision d'octroi.</p>
        </div>
      </header>
      {SIMULATED && (
        <div className="banner" role="note">
          <div className="container">
            <strong>Mode simulé.</strong> Le formulaire vient d'un exemple de schéma en JSON (tiré de docs/api.md) et la
            réponse est calculée dans le navigateur : aucune API n'est contactée et les probabilités sont fictives.
          </div>
        </div>
      )}
      <main className="container">{children}</main>
      {contractVersion && <footer className="container footer">Contrat de données : version {contractVersion}</footer>}
    </>
  )
}

function withError(errors, name, error) {
  const { [name]: _previous, ...others } = errors
  return error ? { ...others, [name]: error } : others
}
