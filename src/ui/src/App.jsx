import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { SIMULATED, getSchema } from './api.js'
import { PSQL_COMMAND, demoProgress, demoStatus, demoSteps, newRun, nextStep } from './demo.js'
import { explainError } from './explain.js'
import { predictionEntry, trainingEntry } from './history.js'
import { errorMessage } from './messages.js'
import { parseFields } from './schema.js'
import { ErrorPanel, useCopy } from './components/common.jsx'
import HistoryTab from './components/history/HistoryTab.jsx'
import {
  Footer,
  Header,
  SimulatedRibbon,
  StatusBanner,
  StatusLight,
  TechnicalLink,
  TourLink,
} from './components/layout.jsx'
import LoanRequest from './components/loan/LoanRequest.jsx'
import { CursorAura, ScrollProgress, useClickRings } from './components/motion.jsx'
import ModelSpace from './components/model/ModelSpace.jsx'
import PresenterBar from './components/tour/PresenterBar.jsx'
import TourPage, { COMMAND_ID } from './components/tour/TourPage.jsx'
import RiskField, { prefersReducedMotion } from './scene/RiskField.jsx'
import useHealth from './useHealth.js'

// Parties de l'agent, à gauche dans la barre. L'Espace technique (modèle et entraînements) et la
// visite guidée sont des pages à part, à droite. L'adresse de la page en garde la trace
// (#demande...) : un rechargement ou le bouton Précédent du navigateur retrouve la page affichée.
const TABS = [
  { id: 'demande', label: 'Demande de prêt' },
  { id: 'suivi', label: 'Suivi' },
]
const TECHNICAL = 'modele'
const TOUR = 'visite'
const PAGES = [...TABS.map((tab) => tab.id), TECHNICAL, TOUR]

// Adresse de MLflow vue du navigateur : celle de Docker Compose (README), sauf réglage contraire.
const MLFLOW_URL = import.meta.env.VITE_MLFLOW_URL || 'http://localhost:5050'

function pageFromHash() {
  const id = window.location.hash.slice(1)
  // Les chapitres de la visite ont leur propre ancre (#visite-schema...) : elle reste dans la visite.
  if (id.startsWith(`${TOUR}-`)) return TOUR
  return PAGES.includes(id) ? id : TABS[0].id
}

// L'interface : le fond animé, la barre avec les parties du produit, la partie choisie, le pied
// de page, et la barre de présentation pendant la visite guidée.
// Rien n'est gardé dans le navigateur : ni stockage local, ni cookie, ni saisie automatique. Le
// déroulé de la visite guidée repart donc de zéro au rechargement.
export default function App() {
  const [tab, setTab] = useState(pageFromHash)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [schema, setSchema] = useState({ status: 'loading' })
  const status = useHealth()
  // Suivi de la séance : prédictions et entraînements, dans l'ordre d'arrivée.
  const [history, setHistory] = useState([])
  const lastEntryId = useRef(0)
  // Avis enregistrés ({feedback, comment}), par identifiant d'inférence : l'écran de décision et le
  // suivi les montrent, et la zone de commentaire reprend le commentaire enregistré.
  const [feedbacks, setFeedbacks] = useState({})
  // Décision à réafficher dans la partie Demande de prêt, demandée depuis le suivi.
  const [reopen, setReopen] = useState(null)
  // Change à chaque clic sur le logo : la demande de prêt revient au choix du dossier.
  const [home, setHome] = useState(0)
  // Ambiance du fond animé demandée par chaque partie : celle de la partie affichée est montrée.
  const [moods, setMoods] = useState({ demande: 'idle', [TECHNICAL]: 'idle' })
  // Visite guidée : en cours (la barre de présentation suit), étape qui se joue, et le déroulé
  // (étapes jouées, étapes montrées hors de l'interface, réponses qui comptent : voir demo.js).
  const [presenting, setPresenting] = useState(false)
  const [running, setRunning] = useState(null)
  const [demoRun, setDemoRun] = useState(() => newRun())
  const loan = useRef(null)
  const model = useRef(null)
  const command = useCopy()
  useClickRings()

  useEffect(() => {
    const onHashChange = () => setTab(pageFromHash())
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

  const steps = useMemo(
    () => (schema.status === 'ready' ? demoSteps(Object.keys(schema.examples), { simulated: SIMULATED }) : []),
    [schema],
  )
  const progress = demoProgress(steps, history, demoRun)
  const next = nextStep(steps, progress, demoRun)
  const tourStatus = demoStatus(demoRun, next)

  function reloadSchema() {
    setSchema({ status: 'loading' })
    setLoadAttempt((attempt) => attempt + 1)
    status.refresh()
  }

  // Change de partie. Quand le navigateur le permet, l'ancienne page s'efface et la nouvelle
  // arrive (voir ::view-transition dans base.css). La partie change dans un seul rendu : le titre
  // du nouvel écran peut prendre le focus.
  function openTab(id) {
    if (id === tab) return
    const change = () => {
      flushSync(() => setTab(id))
      window.location.hash = id
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    if (document.startViewTransition && !prefersReducedMotion()) document.startViewTransition(change)
    else change()
  }

  function addToHistory(makeEntry) {
    lastEntryId.current += 1
    const entry = makeEntry(lastEntryId.current)
    setHistory((previous) => [...previous, entry])
  }

  // Vider le Suivi efface la séance. La visite guidée repart aussi de zéro : le nouveau déroulé
  // ne compte que ce qui arrive ensuite.
  function clearHistory() {
    setHistory([])
    setDemoRun(newRun(lastEntryId.current))
  }

  function goHome() {
    setHome((count) => count + 1)
    if (tab === 'demande') window.scrollTo({ top: 0 })
    else openTab('demande')
  }

  function reopenDecision(prediction) {
    setReopen({ prediction })
    openTab('demande')
  }

  function markPlayed(stepId) {
    setDemoRun((current) => ({ ...current, played: new Set(current.played).add(stepId) }))
  }

  function visit(stepId) {
    setDemoRun((current) => ({ ...current, visited: new Set(current.visited).add(stepId) }))
  }

  // Sur la page de la visite, une étape jouée sur place (état, base, MLflow) descend en douceur au
  // milieu de l'écran : son résultat se voit, même lancée depuis le bouton du haut de la page.
  function showStep(stepId) {
    document
      .getElementById(`visite-etape-${stepId}`)
      ?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }

  // Joue une étape de la visite guidée. Une étape de prédiction ou d'entraînement n'est cochée
  // que par sa réponse, quand elle arrive dans le suivi. La base et MLflow se montrent hors de
  // l'interface : la commande est copiée, et la page de la visite s'ouvre là où elle est affichée ;
  // MLflow s'ouvre dans son onglet.
  async function activate(step) {
    if (running !== null) return
    setPresenting(true)
    markPlayed(step.id)
    if (step.kind === 'database') {
      command.copy('psql', PSQL_COMMAND, COMMAND_ID)
      visit(step.id)
      if (tab === TOUR) showStep(step.id)
      else {
        openTab(TOUR)
        // La page de la visite s'affiche d'abord, puis elle descend jusqu'à l'étape.
        setTimeout(() => showStep(step.id), 500)
      }
      return
    }
    if (step.kind === 'mlflow') {
      window.open(mlflowLink(status.health), '_blank', 'noopener')
      visit(step.id)
      if (tab === TOUR) showStep(step.id)
      return
    }
    setRunning(step.id)
    try {
      if (step.kind === 'health') {
        if (tab === TOUR) showStep(step.id)
        // L'étape « L'application est prête » n'est cochée que si GET /health le dit.
        if ((await status.refresh()).state === 'ok') visit(step.id)
      } else if (step.kind === 'predict') {
        openTab('demande')
        await loan.current?.play(step.profile)
      } else if (step.kind === 'train') {
        openTab(TECHNICAL)
        model.current?.prepare(step.preset)
      } else if (step.kind === 'history') {
        openTab('suivi')
        visit(step.id)
      }
    } finally {
      setRunning(null)
    }
  }

  // Relance la démonstration terminée : un nouveau déroulé, qui ne compte que les réponses à venir.
  // Le suivi de la séance reste tel quel. La première étape se joue tout de suite, comme au
  // lancement.
  function restartTour() {
    if (running !== null || steps.length === 0) return
    setDemoRun(newRun(lastEntryId.current))
    activate(steps[0])
  }

  // La touche Page suivante, celle d'une télécommande de présentation, joue l'étape suivante :
  // sur la page de la visite, et partout pendant qu'elle est en cours.
  useEffect(() => {
    if (!next || (!presenting && tab !== TOUR)) return undefined
    const onKey = (event) => {
      if (event.key !== 'PageDown') return
      // Dans un champ, la touche garde son rôle habituel.
      if (event.target.closest?.('input, textarea, select')) return
      event.preventDefault()
      activate(next)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  // La barre de présentation paraît dès le lancement, page de la visite comprise.
  const showPresenter = presenting && steps.length > 0

  return (
    <>
      <RiskField mood={moods[tab] ?? 'idle'} />
      <ScrollProgress />
      <div className="app" data-presenting={showPresenter || undefined}>
        <Header tabs={TABS} current={tab} onOpen={openTab} onHome={goHome}>
          <StatusLight
            health={status.health}
            checkedAt={status.checkedAt}
            checking={status.checking}
            onRefresh={status.refresh}
          />
          <TourLink current={tab === TOUR} onOpen={() => openTab(TOUR)} />
          <TechnicalLink current={tab === TECHNICAL} onOpen={() => openTab(TECHNICAL)} />
        </Header>
        <StatusBanner
          health={status.health}
          checking={status.checking}
          onRefresh={status.refresh}
          onOpenModel={() => openTab(TECHNICAL)}
        />
        {SIMULATED && <SimulatedRibbon />}
        <main className="page" id="contenu">
          {/* Les parties restent montées quand on en change : chacune garde son écran et sa saisie. */}
          <div hidden={tab !== 'demande'}>
            <LoanTab
              ref={loan}
              schema={schema}
              health={status.health}
              onRetry={reloadSchema}
              onServiceError={status.refresh}
              onOpenModel={() => openTab(TECHNICAL)}
              onOpenTour={() => openTab(TOUR)}
              onPrediction={(prediction) => addToHistory((id) => predictionEntry(id, prediction))}
              feedbacks={feedbacks}
              onFeedback={(inferenceId, value) => setFeedbacks((previous) => ({ ...previous, [inferenceId]: value }))}
              reopen={reopen}
              home={home}
              onMood={(mood) => setMoods((previous) => ({ ...previous, demande: mood }))}
            />
          </div>
          <div hidden={tab !== 'suivi'}>
            <HistoryTab
              entries={history}
              feedbacks={feedbacks}
              onClear={clearHistory}
              onReopen={reopenDecision}
              onNew={() => openTab('demande')}
              active={tab === 'suivi'}
            />
          </div>
          <div hidden={tab !== TECHNICAL}>
            <ModelSpace
              ref={model}
              health={status.health}
              checking={status.checking}
              onRefreshHealth={status.refresh}
              onTrained={(run) => addToHistory((id) => trainingEntry(id, run))}
              trainings={history.filter((entry) => entry.kind === 'training')}
              mlflowUrl={SIMULATED ? null : mlflowLink(status.health)}
              onMood={(mood) => setMoods((previous) => ({ ...previous, [TECHNICAL]: mood }))}
              active={tab === TECHNICAL}
            />
          </div>
          <div hidden={tab !== TOUR}>
            <TourPage
              steps={steps}
              progress={progress}
              next={next}
              status={tourStatus}
              running={running}
              health={status.health}
              fieldCount={schema.status === 'ready' ? schema.fields.length : null}
              schemaStatus={schema.status}
              simulated={SIMULATED}
              onActivate={activate}
              onRestart={restartTour}
              copyMessage={command.message}
            />
          </div>
        </main>
        <Footer contractVersion={schema.contractVersion} />
      </div>
      {showPresenter && (
        <PresenterBar
          steps={steps}
          progress={progress}
          next={next}
          running={running}
          onActivate={activate}
          onRestart={restartTour}
          onOpenTour={tab === TOUR ? null : () => openTab(TOUR)}
          onClose={() => setPresenting(false)}
        />
      )}
      <CursorAura />
    </>
  )
}

function LoanTab({ schema, onRetry, ...requestProps }) {
  if (schema.status === 'loading') {
    return (
      <div className="screen">
        <p className="loading">Chargement du formulaire…</p>
      </div>
    )
  }
  if (schema.status === 'error') {
    // GET /schema a échoué : sans schéma, pas de formulaire. Le message est celui de l'API ou de
    // http.js, suivi d'un conseil.
    return (
      <div className="screen">
        <ErrorPanel
          title="Le formulaire n’a pas pu être chargé"
          message={errorMessage(schema.error)}
          advice={explainError(schema.error, { during: 'schema' }).advice}
        >
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            Réessayer
          </button>
        </ErrorPanel>
      </div>
    )
  }
  return <LoanRequest schema={schema} {...requestProps} />
}

// Page du modèle en service dans le Model Registry, ou l'accueil de MLflow sans modèle connu.
function mlflowLink(health) {
  return health.model ? `${MLFLOW_URL}/#/models/${encodeURIComponent(health.model.name)}` : MLFLOW_URL
}
