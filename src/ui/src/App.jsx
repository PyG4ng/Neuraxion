import { useEffect, useState } from 'react'
import { SIMULATED, getSchema } from './api.js'
import { explainError } from './explain.js'
import { parseFields } from './schema.js'
import Footer from './components/layout/Footer.jsx'
import Header from './components/layout/Header.jsx'
import LoanRequest from './components/loan/LoanRequest.jsx'
import StatusBanner from './components/status/StatusBanner.jsx'
import StatusLight from './components/status/StatusLight.jsx'
import { SimulatedRibbon } from './components/status/Simulated.jsx'
import useHealth from './useHealth.js'

// Onglets de la barre. L'adresse de la page en garde la trace (#demande...) : un rechargement ou le
// bouton Précédent du navigateur retrouve l'onglet.
const TABS = [{ id: 'demande', label: 'Demande de prêt' }]

function tabFromHash() {
  const id = window.location.hash.slice(1)
  return TABS.some((tab) => tab.id === id) ? id : TABS[0].id
}

// L'interface : une barre avec les onglets, la partie choisie, et le pied de page.
// Rien n'est gardé dans le navigateur : ni stockage local, ni cookie, ni saisie automatique.
export default function App() {
  const [tab, setTab] = useState(tabFromHash)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [schema, setSchema] = useState({ status: 'loading' })
  const status = useHealth()

  useEffect(() => {
    const onHashChange = () => setTab(tabFromHash())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    let current = true
    getSchema()
      .then((response) => {
        const fields = parseFields(response.request_schema)
        if (!current) return
        setSchema({
          status: 'ready',
          fields,
          examples: response.examples ?? {},
          contractVersion: response.contract_version,
        })
      })
      .catch((error) => {
        if (current) setSchema({ status: 'error', error })
      })
    return () => {
      current = false
    }
  }, [loadAttempt])

  function reloadSchema() {
    setSchema({ status: 'loading' })
    setLoadAttempt((attempt) => attempt + 1)
  }

  return (
    <div className="app">
      <Header
        tabs={TABS}
        current={tab}
        onHome={() => setTab('demande')}
        status={
          <StatusLight
            health={status.health}
            checkedAt={status.checkedAt}
            checking={status.checking}
            onRefresh={status.refresh}
          />
        }
      />
      <StatusBanner
        health={status.health}
        checking={status.checking}
        onRefresh={status.refresh}
        onOpenTraining={() => {
          window.location.hash = 'entrainement'
        }}
      />
      {SIMULATED && <SimulatedRibbon />}
      <main className="page" id="contenu">
        {tab === 'demande' && <LoanTab schema={schema} onRetry={reloadSchema} />}
      </main>
      <Footer contractVersion={schema.contractVersion} />
    </div>
  )
}

function LoanTab({ schema, onRetry }) {
  if (schema.status === 'loading') {
    return (
      <div className="screen">
        <p className="card loading">Chargement du formulaire…</p>
      </div>
    )
  }
  if (schema.status === 'error') return <SchemaError error={schema.error} onRetry={onRetry} />
  return <LoanRequest schema={schema} />
}

function SchemaError({ error, onRetry }) {
  const explanation = explainError(error, { during: 'schema' })
  return (
    <div className="screen">
      <section className="card request-error" role="alert">
        <div className="request-error-text">
          <h1 className="screen-title">Le formulaire n’a pas pu être chargé</h1>
          <p className="error-message" data-tone="danger">
            <strong>{explanation.title}.</strong> {explanation.message}
          </p>
          {explanation.advice && <p className="muted">{explanation.advice}</p>}
          <div className="error-actions">
            <button type="button" className="btn btn-primary" onClick={onRetry}>
              Réessayer
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
