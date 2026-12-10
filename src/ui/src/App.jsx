import { useEffect, useRef, useState } from 'react'
import { getSchema, predict, SIMULATED } from './api.js'
import FieldInput from './components/FieldInput.jsx'
import Result from './components/Result.jsx'
import { explainError } from './explain.js'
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
        if (current) setForm({ status: 'error', error })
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
    const explanation = explainError(form.error, { during: 'schema' })
    return (
      <Page>
        <div className="card result result-failed" role="alert">
          <h2>Le formulaire n'a pas pu être chargé</h2>
          <p>
            <strong>{explanation.title}.</strong> {explanation.message}
          </p>
          {explanation.advice && <p>{explanation.advice}</p>}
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

      {outcome && <Result outcome={outcome} ref={resultRef} />}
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
            <strong>Mode simulé.</strong> Le formulaire vient d'un contrat d'illustration à quatre variables et la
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
