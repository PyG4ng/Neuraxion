import { useEffect, useRef, useState } from 'react'
import { SIMULATED, getSchema } from './api.js'
import { explainError } from './explain.js'
import { predictionEntry, trainingEntry } from './history.js'
import { errorMessage } from './messages.js'
import closedSvg from './drawings/guichet-ferme.svg?raw'
import ErrorPanel from './components/ErrorPanel.jsx'
import { parseFields } from './schema.js'
import Footer from './components/layout/Footer.jsx'
import Header from './components/layout/Header.jsx'
import HistoryTab from './components/history/HistoryTab.jsx'
import LoanRequest from './components/loan/LoanRequest.jsx'
import TrainingTab from './components/training/TrainingTab.jsx'
import StatusBanner from './components/status/StatusBanner.jsx'
import StatusLight from './components/status/StatusLight.jsx'
import { SimulatedRibbon } from './components/status/Simulated.jsx'
import useHealth from './useHealth.js'

// Onglets de la barre. L'adresse de la page en garde la trace (#demande...) : un rechargement ou le
// bouton Précédent du navigateur retrouve l'onglet.
const TABS = [
  { id: 'demande', label: 'Demande de prêt' },
  { id: 'entrainement', label: 'Entraînement' },
  { id: 'historique', label: 'Historique' },
]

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
  // Historique de la séance : prédictions et entraînements, dans l'ordre d'arrivée.
  const [history, setHistory] = useState([])
  const lastEntryId = useRef(0)
  // Avis enregistrés ({feedback, comment}), par identifiant d'inférence : l'écran de décision et la
  // frise les montrent, et la zone de commentaire reprend le commentaire enregistré.
  const [feedbacks, setFeedbacks] = useState({})
  // Décision à réafficher dans l'onglet Demande de prêt, demandée depuis la frise.
  const [reopen, setReopen] = useState(null)
  // Change à chaque clic sur le logo : la demande de prêt revient au choix du dossier.
  const [home, setHome] = useState(0)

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
    status.refresh()
  }

  function openTraining() {
    window.location.hash = 'entrainement'
  }

  function addToHistory(makeEntry) {
    lastEntryId.current += 1
    const entry = makeEntry(lastEntryId.current)
    setHistory((previous) => [...previous, entry])
  }

  function goHome() {
    setHome((count) => count + 1)
    setTab('demande')
  }

  function reopenDecision(prediction) {
    setReopen({ prediction })
    // L'onglet change dans le même rendu : le titre de la décision peut prendre le focus.
    setTab('demande')
    window.location.hash = 'demande'
  }

  return (
    <div className="app">
      <Header
        tabs={TABS}
        current={tab}
        onHome={goHome}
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
        onOpenTraining={openTraining}
      />
      {SIMULATED && <SimulatedRibbon />}
      <main className="page" id="contenu">
        {/* Les onglets restent montés quand on en change : chacun garde son écran et sa saisie. */}
        <div hidden={tab !== 'demande'}>
          <LoanTab
            schema={schema}
            onRetry={reloadSchema}
            onServiceError={status.refresh}
            onOpenTraining={openTraining}
            onPrediction={(prediction) => addToHistory((id) => predictionEntry(id, prediction))}
            feedbacks={feedbacks}
            onFeedback={(inferenceId, value) => setFeedbacks((previous) => ({ ...previous, [inferenceId]: value }))}
            reopen={reopen}
            home={home}
          />
        </div>
        <div hidden={tab !== 'entrainement'}>
          <TrainingTab
            health={status.health}
            onRefreshHealth={status.refresh}
            onTrained={(run) => addToHistory((id) => trainingEntry(id, run))}
          />
        </div>
        <div hidden={tab !== 'historique'}>
          <HistoryTab
            active={tab === 'historique'}
            entries={history}
            feedbacks={feedbacks}
            onClear={() => setHistory([])}
            onReopen={reopenDecision}
          />
        </div>
      </main>
      <Footer contractVersion={schema.contractVersion} />
    </div>
  )
}

function LoanTab({ schema, onRetry, ...requestProps }) {
  if (schema.status === 'loading') {
    return (
      <div className="screen">
        <p className="card loading">Chargement du formulaire…</p>
      </div>
    )
  }
  if (schema.status === 'error') return <SchemaError error={schema.error} onRetry={onRetry} />
  return <LoanRequest schema={schema} {...requestProps} />
}

// GET /schema a échoué : sans schéma, pas de formulaire. Le message est celui de l'API ou de
// http.js, suivi d'un conseil.
function SchemaError({ error, onRetry }) {
  return (
    <div className="screen">
      <ErrorPanel
        drawing={closedSvg}
        title="Le formulaire n’a pas pu être chargé"
        message={errorMessage(error)}
        advice={explainError(error, { during: 'schema' }).advice}
      >
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          Réessayer
        </button>
      </ErrorPanel>
    </div>
  )
}
