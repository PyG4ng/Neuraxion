// Visite guidée : la page à part qui sert à présenter la plateforme. Trois chapitres : ce que fait
// Neuraxion, comment elle fonctionne (le schéma animé), puis la démonstration de docs/demo.md,
// étape par étape. Chaque étape ouvre le vrai écran du produit ; les résultats affichés sont les
// réponses de l'API, rien n'est joué d'avance.
import { useEffect, useState } from 'react'
import { PSQL_COMMAND } from '../../demo.js'
import { formatPercent, plural } from '../../format.js'
import { statusRows } from '../../health.js'
import { prefersReducedMotion } from '../../scene/RiskField.jsx'
import { CopyStatus, ScreenTitle } from '../common.jsx'
import { ArrowRight, CheckIcon, PlayIcon, RefreshIcon } from '../icons.jsx'
import { SplitText, magnetic } from '../motion.jsx'

/** Identifiant du bloc qui montre la commande psql, sélectionné si la copie est refusée. */
export const COMMAND_ID = 'visite-commande-psql'

/**
 * @param {object} props
 * @param {import('../../demo.js').DemoStep[]} props.steps
 * @param {Object<string, {done: boolean, result: string|null}>} props.progress
 * @param {import('../../demo.js').DemoStep|null} props.next  étape à jouer (demo.js, nextStep)
 * @param {'idle'|'started'|'finished'} props.status  démonstration pas commencée, en cours ou terminée
 * @param {string|null} props.running   étape en train de se jouer
 * @param {import('../../health.js').Health} props.health
 * @param {number|null} props.fieldCount  nombre de variables d'un dossier (GET /schema), null s'il n'est pas lu
 * @param {'loading'|'ready'|'error'} props.schemaStatus  sans GET /schema, la démonstration n'a pas d'étapes
 * @param {boolean} props.simulated     mode simulé : ni base ni MLflow à montrer
 * @param {(step: import('../../demo.js').DemoStep) => void} props.onActivate  joue une étape
 * @param {() => void} props.onRestart  relance la démonstration terminée, depuis la première étape
 * @param {string} props.copyMessage    message de la dernière copie de la commande
 */
export default function TourPage({
  steps,
  progress,
  next,
  status,
  running,
  health,
  fieldCount,
  schemaStatus,
  simulated,
  onActivate,
  onRestart,
  copyMessage,
}) {
  const done = steps.filter((step) => progress[step.id]?.done).length
  const threshold = health.model ? formatPercent(health.model.decision_threshold) : null
  return (
    <div className="screen tour">
      <section className="tour-hero rise">
        <p className="chip">Visite guidée</p>
        <ScreenTitle className="tour-title">
          <SplitText text="Neuraxion, expliqué en" />{' '}
          <em>
            <SplitText text="cinq minutes." start={20} />
          </em>
        </ScreenTitle>
        <p className="tour-lead">
          Ce que fait la plateforme, comment elle fonctionne, puis la démonstration en direct&nbsp;: chaque étape ouvre
          le vrai écran du produit.
        </p>
        <div className="tour-hero-actions">
          {schemaStatus !== 'ready' ? (
            <span className="muted">
              {schemaStatus === 'loading'
                ? 'Chargement de la démonstration…'
                : 'La démonstration n’a pas pu être chargée\u00a0: ouvrez Demande de prêt pour réessayer.'}
            </span>
          ) : status === 'finished' ? (
            <>
              <button
                type="button"
                className="btn btn-lime btn-lg magnetic"
                disabled={running !== null}
                onClick={onRestart}
                {...magnetic}
              >
                <RefreshIcon size={16} />
                Relancer la démonstration
              </button>
              <span className="tour-finished">
                <CheckIcon size={16} />
                Démonstration terminée
              </span>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-lime btn-lg magnetic"
              disabled={running !== null}
              onClick={() => onActivate(next)}
              {...magnetic}
            >
              <PlayIcon size={16} />
              {status === 'idle' ? 'Lancer la démonstration' : 'Reprendre la démonstration'}
            </button>
          )}
          <nav className="tour-chapters" aria-label="Chapitres de la visite">
            <a href="#visite-role">Ce que fait Neuraxion</a>
            <a href="#visite-schema">Comment ça marche</a>
            <a href="#visite-demo">La démonstration</a>
          </nav>
        </div>
        <div className="tour-hero-rings" aria-hidden="true" />
      </section>

      <section id="visite-role" className="tour-section" aria-labelledby="titre-role">
        <ChapterHead number="1" id="titre-role" title="Ce que fait Neuraxion" />
        <div className="tour-cards">
          <article className="card tour-card">
            <span className="tour-card-number">1</span>
            <h3>Une question</h3>
            <p>
              Ce prêt sera-t-il remboursé&nbsp;? Neuraxion estime la probabilité de défaut d’un prêt LendingClub de
              36&nbsp;mois, à partir des {fieldCount === null ? 'variables' : plural(fieldCount, 'variable')} du dossier.
            </p>
          </article>
          <article className="card tour-card">
            <span className="tour-card-number">2</span>
            <h3>Une règle lisible</h3>
            <p>
              Le risque de défaut est dit élevé dès que cette probabilité atteint le seuil de décision du modèle en
              service{threshold ? `, aujourd’hui ${threshold}` : ''}. Sous le seuil, il est dit faible. Neuraxion
              estime un risque&nbsp;: la décision reste à l’agent.
            </p>
          </article>
          <article className="card tour-card">
            <span className="tour-card-number">3</span>
            <h3>Un garde-fou</h3>
            <p>
              Un modèle candidat ne remplace celui en service que s’il passe la barre, puis fait mieux que lui&nbsp;: sa
              ROC-AUC doit atteindre le seuil de promotion et dépasser celle du modèle en service. Sinon le refus est
              tracé et rien ne change.
            </p>
          </article>
        </div>
      </section>

      <section id="visite-schema" className="tour-section" aria-labelledby="titre-schema">
        <ChapterHead number="2" id="titre-schema" title="Comment ça marche" />
        <Architecture />
      </section>

      <section id="visite-demo" className="tour-section" aria-labelledby="titre-demo">
        <ChapterHead number="3" id="titre-demo" title="La démonstration">
          {steps.length > 0 && (
            <span className="tour-progress">
              {done} sur {plural(steps.length, 'étape')}
            </span>
          )}
        </ChapterHead>
        <ol className="tour-steps">
          {steps.map((step, index) => {
            const state = progress[step.id]
            const current = next?.id === step.id
            return (
              <li
                key={step.id}
                id={`visite-etape-${step.id}`}
                className="tour-step"
                data-done={state.done || undefined}
                data-current={current || undefined}
              >
                <span className="tour-step-number">{state.done ? <CheckIcon size={18} /> : index + 1}</span>
                <div className="tour-step-body">
                  <h3>{step.title}</h3>
                  <p>{step.say}</p>
                  <StepNote step={step} copyMessage={copyMessage} />
                  <StepResult step={step} state={state} health={health} />
                </div>
                <button
                  type="button"
                  className={current ? 'btn btn-lime' : 'btn btn-sm'}
                  disabled={running !== null}
                  aria-busy={running === step.id || undefined}
                  onClick={() => onActivate(step)}
                >
                  {running === step.id ? 'En cours…' : state.done && step.kind === 'predict' ? 'Rejouer' : step.action}
                  {current && running !== step.id && <ArrowRight />}
                </button>
              </li>
            )
          })}
        </ol>
        <p className="tour-foot">
          <span className="kbd">Page suiv.</span> joue l’étape suivante, comme une télécommande de présentation. Une
          barre de présentation vous suit sur les écrans du produit.
          {simulated && ' En mode simulé, il n’y a ni base ni MLflow\u00a0: les deux étapes qui les montrent sont retirées.'}
        </p>
      </section>
    </div>
  )
}

function ChapterHead({ number, id, title, children }) {
  return (
    <div className="tour-chapter-head">
      <span className="tour-chapter-number">Chapitre {number}</span>
      <h2 id={id} className="tour-chapter-title">
        {title}
      </h2>
      {children}
    </div>
  )
}

// Ce qu'une étape montre en dehors de l'interface, ou ce qu'elle laisse à faire.
function StepNote({ step, copyMessage }) {
  if (step.kind === 'database') {
    return (
      <>
        <pre id={COMMAND_ID} className="code-box">
          {PSQL_COMMAND}
        </pre>
        <CopyStatus message={copyMessage} />
      </>
    )
  }
  if (step.kind === 'train') {
    return (
      <p className="tour-step-note">
        L’Espace technique s’ouvre avec ce préréglage choisi. Tapez la clé, lancez, puis suivez le candidat jusqu’à la
        barre.
      </p>
    )
  }
  return null
}

// Le résultat d'une étape faite : la réponse reçue, jamais un résultat attendu.
function StepResult({ step, state, health }) {
  if (!state.done) return null
  if (step.kind === 'health') {
    return (
      <ul className="tour-step-result">
        {statusRows(health).rows.map((row) => (
          <li key={row.text}>{row.text}</li>
        ))}
      </ul>
    )
  }
  return state.result ? <p className="tour-step-result">{state.result}</p> : null
}

// Le schéma de l'application (README) : quatre services, et le chemin d'une demande ou d'un
// entraînement. Les tracés sont dans le repère du dessin (720 × 360).
const LINKS = {
  uiToApi: 'M190 180 H275',
  apiToUi: 'M275 180 H190',
  apiToRegistry: 'M445 160 C490 160 485 80 530 80',
  registryToApi: 'M530 80 C485 80 490 160 445 160',
  apiToBase: 'M445 200 C490 200 485 280 530 280',
  baseToApi: 'M530 280 C485 280 490 200 445 200',
}

const FLOWS = {
  demande: {
    label: 'Une demande',
    stages: [
      { path: 'uiToApi', nodes: ['ui', 'api'], code: 'POST /predict', text: 'Le formulaire envoie le dossier à l’API.' },
      {
        path: 'registryToApi',
        nodes: ['registry', 'api'],
        code: '@champion',
        text: 'Le modèle en service, pris dans le registre de MLflow, estime la probabilité de défaut.',
      },
      {
        path: 'apiToBase',
        nodes: ['api', 'base'],
        code: 'table inferences',
        text: 'L’API enregistre le dossier, le résultat et la version du modèle.',
      },
      {
        path: 'apiToUi',
        nodes: ['api', 'ui'],
        code: 'approve / reject',
        text: 'Le résultat revient à l’écran\u00a0: risque faible sous le seuil de décision, élevé à partir du seuil.',
      },
    ],
  },
  entrainement: {
    label: 'Un entraînement',
    stages: [
      {
        path: 'uiToApi',
        nodes: ['ui', 'api'],
        code: 'POST /train',
        text: 'L’Espace technique lance l’entraînement, protégé par une clé.',
      },
      {
        path: 'baseToApi',
        nodes: ['base', 'api'],
        code: 'table d’entraînement',
        text: 'Le pipeline scikit-learn s’entraîne sur les prêts chargés en base.',
      },
      {
        path: 'apiToRegistry',
        nodes: ['api', 'registry'],
        code: 'run + ROC-AUC',
        text: 'Le run est enregistré dans MLflow avec sa ROC-AUC.',
      },
      {
        path: 'apiToUi',
        nodes: ['api', 'ui'],
        code: 'promoted / rejected',
        text: 'Si la ROC-AUC atteint le seuil de promotion et dépasse celle du modèle en service, le modèle devient la nouvelle version en service. Sinon rien ne change.',
      },
    ],
  },
}

const NODES = [
  { id: 'ui', x: 20, y: 130, title: 'Interface', detail: 'React' },
  { id: 'api', x: 275, y: 130, title: 'API', detail: 'FastAPI' },
  { id: 'registry', x: 530, y: 30, title: 'MLflow', detail: 'runs et registre' },
  { id: 'base', x: 530, y: 230, title: 'PostgreSQL', detail: 'prêts et inférences' },
]

const STAGE_MS = 2200

function Architecture() {
  const [flow, setFlow] = useState('demande')
  const [stage, setStage] = useState(0)
  const [still] = useState(prefersReducedMotion)
  const { stages } = FLOWS[flow]
  const current = stages[stage]

  // Le paquet passe d'une étape à la suivante, en boucle.
  useEffect(() => {
    if (still) return undefined
    const timer = setInterval(() => setStage((value) => (value + 1) % stages.length), STAGE_MS)
    return () => clearInterval(timer)
  }, [flow, still, stages.length])

  function choose(next) {
    setFlow(next)
    setStage(0)
  }

  return (
    <div className="card schema">
      <div className="schema-flows" role="group" aria-label="Chemin à montrer">
        {Object.entries(FLOWS).map(([id, item]) => (
          <button key={id} type="button" className="schema-flow" aria-pressed={id === flow} onClick={() => choose(id)}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="schema-body">
        <svg className="schema-drawing" viewBox="0 0 720 360" aria-hidden="true" focusable="false">
          {['uiToApi', 'apiToRegistry', 'apiToBase'].map((link) => (
            <path key={link} className="schema-link" d={LINKS[link]} />
          ))}
          <path key={`${flow}-${stage}`} className="schema-link schema-link-active" d={LINKS[current.path]} pathLength="1" />
          {NODES.map((node) => (
            <g key={node.id} className="schema-node" data-active={current.nodes.includes(node.id) || undefined}>
              <rect x={node.x} y={node.y} width="170" height="100" rx="26" />
              <text className="schema-node-title" x={node.x + 85} y={node.y + 46} textAnchor="middle">
                {node.title}
              </text>
              <text className="schema-node-detail" x={node.x + 85} y={node.y + 70} textAnchor="middle">
                {node.detail}
              </text>
            </g>
          ))}
          {!still && (
            <circle
              key={`paquet-${flow}-${stage}`}
              className="schema-packet"
              r="11"
              style={{ offsetPath: `path('${LINKS[current.path]}')` }}
            />
          )}
        </svg>
        <ol className="schema-stages">
          {stages.map((item, index) => (
            <li key={item.text} className="schema-stage" data-active={index === stage || undefined}>
              <button type="button" onClick={() => setStage(index)}>
                <span className="schema-stage-number">{index + 1}</span>
                <span className="schema-stage-text">
                  <code>{item.code}</code>
                  {item.text}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
