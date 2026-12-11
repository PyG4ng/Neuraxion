// Espace Modèle, pour l'équipe qui gère le modèle : la fiche du modèle en service (GET /health),
// puis l'entraînement d'un nouveau modèle : choisir un préréglage et taper la clé, attendre, puis
// lire le verdict de POST /train. La clé part dans l'en-tête X-API-Key, puis elle est effacée :
// rien ne la garde.
import { useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { SIMULATED, train } from '../../api.js'
import { formatElapsed, formatMetric, formatPercent, formatTime } from '../../format.js'
import { servedModel, statusRows } from '../../health.js'
import { errorMessage } from '../../messages.js'
import { scalePosition, scaleTicks } from '../../scale.js'
import { burst } from '../../scene/burst.js'
import { prefersReducedMotion, pulseField } from '../../scene/RiskField.jsx'
import {
  DEFAULT_PRESET,
  PRESETS,
  checkTrainingKey,
  keyRefused,
  modelAtLaunch,
  trainingVerdict,
} from '../../training.js'
import { CopyButton, CopyStatus, ScreenTitle, SimulatedMark, useCopy } from '../common.jsx'
import { ArrowRight, RefreshIcon, StatusIcon, WarningIcon } from '../icons.jsx'
import { Count, SplitText } from '../motion.jsx'
import Rule, { useReveal } from '../Rule.jsx'
import { FieldError } from '../loan/fields.jsx'

/**
 * @param {object} props
 * @param {import('react').Ref<{prepare: (preset: string) => void}>} props.ref
 *   prepare : choisit un préréglage et place le curseur dans la clé, pour la visite guidée
 * @param {import('../../health.js').Health} props.health
 * @param {boolean} props.checking  une lecture de GET /health est en cours
 * @param {() => Promise<import('../../health.js').Health>} props.onRefreshHealth
 * @param {(run: object) => void} props.onTrained  entraînement terminé, pour le suivi
 * @param {(mood: 'idle'|'training'|'approve'|'reject') => void} props.onMood  ambiance du fond animé
 * @param {boolean} props.active  l'espace Modèle est affiché : ses chiffres défilent à l'arrivée
 */
export default function ModelSpace({ ref, health, checking, onRefreshHealth, onTrained, onMood, active }) {
  // choose : préréglage et clé ; waiting : entraînement en cours ; result : verdict.
  const [phase, setPhase] = useState('choose')
  const [moved, setMoved] = useState(false)
  const [preset, setPreset] = useState(DEFAULT_PRESET)
  const [trainingKey, setTrainingKey] = useState('')
  const [keyError, setKeyError] = useState(null)
  // Erreur de lancement qui ne vient pas de la clé (409, 500, API injoignable...).
  const [launchError, setLaunchError] = useState(null)
  // Change quand la clé doit reprendre le focus (erreur, ou étape de la visite guidée).
  const [keyFocus, setKeyFocus] = useState(0)
  const [run, setRun] = useState(null)
  const [result, setResult] = useState(null)
  const [verdict, setVerdict] = useState('idle')

  useEffect(() => {
    onMood(phase === 'waiting' ? 'training' : phase === 'result' ? verdict : 'idle')
  }, [phase, verdict])

  // La clé ne reste pas dans un champ caché : elle est effacée quand on quitte l'espace Modèle.
  useEffect(() => {
    if (!active) setTrainingKey('')
  }, [active])

  useImperativeHandle(ref, () => ({
    prepare(chosen) {
      // Un entraînement en cours garde son écran : le préréglage servira au suivant.
      setPreset(chosen)
      if (phase !== 'waiting') {
        setPhase('choose')
        setKeyFocus((count) => count + 1)
      }
    },
  }))

  function show(next, focusTitle = true) {
    setPhase(next)
    setMoved(focusTitle)
  }

  // Retour au choix avec un message. Le champ de la clé, vidé au départ de la requête, reprend le
  // focus pour la retaper ; il n'est marqué en erreur que si c'est la clé qui est refusée.
  function refuse(message, { onKey = true } = {}) {
    setKeyError(onKey ? message : null)
    setLaunchError(onKey ? null : message)
    setKeyFocus((count) => count + 1)
    show('choose', false)
  }

  async function launch(event) {
    event.preventDefault()
    const problem = checkTrainingKey(trainingKey)
    if (problem) {
      refuse(problem)
      return
    }
    const key = trainingKey
    setTrainingKey('')
    setKeyError(null)
    setLaunchError(null)
    const started = { preset, startedAt: new Date() }
    setRun(started)
    show('waiting')
    // Le modèle en service est relu au lancement (modelAtLaunch) : le verdict dit quelle version
    // la nouvelle remplace.
    const before = modelAtLaunch(servedModel(await onRefreshHealth()), health.model)
    let response = null
    let error = null
    try {
      response = await train(started.preset, key)
    } catch (caught) {
      error = caught
    }
    // Le voyant et la fiche du modèle sont relus après chaque entraînement. Après une promotion,
    // ils disent si l'API sert vraiment la nouvelle version (trainingVerdict).
    const after = servedModel(await onRefreshHealth())
    if (response) {
      setResult({ response, before, after })
      setVerdict('idle')
      onTrained({ ...started, before, response, after, finishedAt: new Date() })
      show('result')
      return
    }
    refuse(errorMessage(error), { onKey: keyRefused(error) })
  }

  return (
    <div className="screen model-screen">
      <div className="model-head rise">
        <p className="chip">Administration</p>
        <h1 className="screen-title">
          <SplitText text="Le modèle" />{' '}
          <em>
            <SplitText text="en service" start={8} />
          </em>
        </h1>
        <p className="lead">
          Cet espace est celui de l’équipe qui gère le modèle&nbsp;: il montre le modèle qui répond aux demandes, et
          permet d’en entraîner un nouveau.
        </p>
      </div>
      <ModelCard health={health} checking={checking} onRefresh={onRefreshHealth} active={active} />
      {phase === 'choose' && (
        <PresetChoice
          preset={preset}
          onPreset={setPreset}
          trainingKey={trainingKey}
          onKey={(value) => {
            setTrainingKey(value)
            if (keyError) setKeyError(null)
          }}
          keyError={keyError}
          launchError={launchError}
          onLaunch={launch}
          keyFocus={keyFocus}
          focus={moved}
        />
      )}
      {phase === 'waiting' && <TrainingWait preset={run.preset} startedAt={run.startedAt} />}
      {phase === 'result' && (
        <TrainingResult
          response={result.response}
          before={result.before}
          after={result.after}
          onAgain={() => {
            setLaunchError(null)
            show('choose')
          }}
          onVerdict={setVerdict}
          focus={moved}
        />
      )}
    </div>
  )
}

// La fiche du modèle qui répond aux demandes, lue dans GET /health.
function ModelCard({ health, checking, onRefresh, active }) {
  const { model } = health
  let missing = 'Inconnu, l’API n’a pas répondu'
  if (health.state === 'no-model' || health.state === 'no-database') missing = 'Aucun modèle en service'
  else if (health.state === 'checking') missing = 'Vérification…'
  return (
    <section className="model-card rise" style={{ '--i': 1 }} aria-label="Modèle en service">
      {model ? (
        <dl className="model-card-facts">
          <div className="model-card-name">
            <dt>Modèle en service</dt>
            <dd>{model.name}</dd>
          </div>
          <div>
            <dt>Version</dt>
            <dd className="model-card-big">
              {/^\d+$/.test(model.version) ? <Count value={Number(model.version)} active={active} /> : model.version}
            </dd>
          </div>
          <div>
            <dt>Seuil de décision</dt>
            <dd className="model-card-big">
              <Count
                value={model.decision_threshold}
                active={active}
                format={formatPercent}
                running={(shown) => formatPercent(shown, 0)}
              />
            </dd>
          </div>
        </dl>
      ) : (
        <p className="model-card-missing">{missing}</p>
      )}
      <div className="model-card-foot">
        <ul className="model-card-rows">
          {statusRows(health).rows.map((row) => (
            <li key={row.text} data-state={row.state}>
              <StatusIcon state={row.state} />
              {row.text}
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-sm btn-lime" onClick={() => onRefresh()} disabled={checking}>
          <RefreshIcon size={14} />
          Actualiser
        </button>
      </div>
    </section>
  )
}

// Une clé refusée (401, 403) s'affiche sous la clé ; les autres erreurs de lancement (409, 500,
// API injoignable...) sous le bouton, sans désigner la clé. Les deux gardent le message de l'API.
function PresetChoice({ preset, onPreset, trainingKey, onKey, keyError, launchError, onLaunch, keyFocus, focus }) {
  const keyId = useId()
  const keyInput = useRef(null)
  useEffect(() => {
    if (keyFocus > 0) keyInput.current?.focus()
  }, [keyFocus])
  const describedBy = [keyError && `${keyId}-erreur`, `${keyId}-aide`].filter(Boolean).join(' ')
  return (
    <form className="training-choice" onSubmit={onLaunch} noValidate autoComplete="off">
      <div className="rise" style={{ '--i': 2 }}>
        <ScreenTitle className="section-title" level={2} focus={focus}>
          Entraîner un nouveau modèle
        </ScreenTitle>
        <p className="lead">
          default montre une promotion avec le modèle du projet, faible montre un refus, et rapide fait un essai plus
          court avec un modèle un peu moins bon. Le nouveau modèle ne remplace celui en service que si sa ROC-AUC
          atteint le seuil de promotion.
        </p>
      </div>
      <div role="radiogroup" aria-label="Préréglage" className="preset-grid">
        {PRESETS.map((item, index) => (
          <label key={item.id} className="preset-card rise" style={{ '--i': 3 + index }}>
            <input
              type="radio"
              name="preset"
              value={item.id}
              checked={item.id === preset}
              onChange={() => onPreset(item.id)}
            />
            <span className="preset-check" aria-hidden="true" />
            <span className="preset-name">{item.id}</span>
            <span className="preset-text">{item.description}</span>
          </label>
        ))}
      </div>
      <div className="card training-launch rise" style={{ '--i': 6 }}>
        <div className="field">
          <label htmlFor={keyId} className="field-label">
            Clé d’entraînement
          </label>
          <input
            ref={keyInput}
            id={keyId}
            className="field-input"
            type="password"
            value={trainingKey}
            onChange={(event) => onKey(event.target.value)}
            aria-invalid={keyError ? true : undefined}
            aria-describedby={describedBy}
            aria-required="true"
            autoComplete="off"
            spellCheck="false"
          />
          {keyError && <FieldError id={`${keyId}-erreur`}>{keyError}</FieldError>}
          <div id={`${keyId}-aide`} className="field-hint">
            Tapée à chaque lancement, effacée ensuite, jamais gardée.
          </div>
        </div>
        <button type="submit" className="btn btn-primary btn-lg">
          Lancer l’entraînement
          <ArrowRight />
        </button>
        {launchError && (
          <p className="error-message training-launch-error" role="alert">
            {launchError} La clé a été effacée&nbsp;: retapez-la pour relancer.
          </p>
        )}
      </div>
    </form>
  )
}

// L'API ne répond qu'à la fin : l'attente ne montre que le temps écoulé, pas une progression.
function TrainingWait({ preset, startedAt }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <section className="training-wait rise" aria-label="Entraînement en cours" aria-busy="true">
      <div className="orbit" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className="training-wait-text">
        <span className="label">Entraînement {preset} en cours</span>
        <div role="timer" aria-label="Temps écoulé" className="training-timer">
          {formatElapsed(now - startedAt.getTime())}
        </div>
        <p>Lancé à {formatTime(startedAt)}. La réponse arrive d’un coup, à la fin.</p>
        <p className="training-wait-note">Les demandes et le suivi restent utilisables pendant l’attente.</p>
      </div>
    </section>
  )
}

// Jauge de la ROC-AUC : de 0,5 (hasard) à 1 (parfait).
const AUC_MIN = 0.5
const AUC_MAX = 1
const tickFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const AUC_TICKS = scaleTicks(AUC_MIN, AUC_MAX, 5).map((tick) => ({ at: tick.at, label: tickFormat.format(tick.value) }))

function TrainingResult({ response, before, after, onAgain, onVerdict, focus }) {
  const verdict = trainingVerdict(response, before, after)
  const [animate] = useState(() => !prefersReducedMotion())
  const { progress, landed } = useReveal(animate)
  const marker = useRef(null)
  const { copied, message, copy } = useCopy()

  useEffect(() => {
    if (!landed) return
    onVerdict(verdict.promoted ? 'approve' : 'reject')
    if (animate && marker.current) {
      const box = marker.current.getBoundingClientRect()
      const x = box.left + box.width / 2
      const y = box.top + box.height / 2
      pulseField(x, y)
      if (verdict.promoted) burst(x, y)
    }
    // Une seule fois, quand la métrique s'arrête.
  }, [landed])

  // La métrique part du bord gauche de la jauge ; à l'arrivée, c'est le texte exact du verdict.
  const start = Math.min(AUC_MIN, response.metric_value)
  const shown = start + progress * (response.metric_value - start)
  const shownMetric = landed ? verdict.metric : formatMetric(shown)

  return (
    <div className="training-result reveal" data-landed={landed || undefined} data-approved={verdict.promoted}>
      <section
        className="verdict rise"
        aria-label="Verdict de l’entraînement"
        data-animated={animate || undefined}
        style={{ '--fx': `${6 + 0.88 * scalePosition(response.metric_value, AUC_MIN, AUC_MAX)}%` }}
      >
        <div className="verdict-top">
          <div className="verdict-figure">
            <span className="label">{verdict.metricLabel}</span>
            <span className="verdict-number" aria-hidden={!landed || undefined}>
              {shownMetric}
            </span>
          </div>
          <div className="verdict-text">
            <ScreenTitle className="verdict-title" level={2} focus={focus}>
              <SplitText text={verdict.title} />
            </ScreenTitle>
            <p className="verdict-reason">{verdict.sentence}</p>
            {verdict.warning && (
              <p className="verdict-warning" role="alert">
                <WarningIcon size={16} />
                {verdict.warning}
              </p>
            )}
            {SIMULATED && <SimulatedMark />}
          </div>
        </div>
        <Rule
          label={`Jauge de 0,5 à 1\u00a0: ${verdict.metricLabel} ${verdict.metric}, seuil de promotion ${verdict.promotionThreshold}.`}
          ticks={AUC_TICKS}
          threshold={{
            at: scalePosition(response.promotion_threshold, AUC_MIN, AUC_MAX),
            label: `Seuil de promotion ${verdict.promotionThreshold}`,
          }}
          markerAt={scalePosition(shown, AUC_MIN, AUC_MAX)}
          good="high"
          outcome={landed ? verdict.promoted : null}
          lowLabel="Refusé sous le seuil"
          highLabel="Promu à partir du seuil"
          markerRef={marker}
        />
        <div className="verdict-bottom">
          <dl className="verdict-facts">
            <div>
              <dt className="label">{verdict.metricLabel}</dt>
              <dd>
                {verdict.metric} · {verdict.reached ? 'atteint le seuil' : 'n’atteint pas le seuil'}
              </dd>
            </div>
            <div>
              <dt className="label">Seuil de promotion</dt>
              <dd>{verdict.promotionThreshold}</dd>
            </div>
            {verdict.decisionThreshold && (
              <div>
                <dt className="label">Nouveau seuil de décision</dt>
                <dd>{verdict.decisionThreshold}</dd>
              </div>
            )}
          </dl>
          <button type="button" className="btn btn-lg" onClick={onAgain}>
            Nouvel entraînement
            <ArrowRight />
          </button>
        </div>
      </section>
      <section className="card panel training-run" aria-label="Run MLflow">
        <span className="label">Run MLflow</span>
        <code id="run-mlflow" className="code-box">
          {response.run_id}
        </code>
        <div className="panel-actions">
          <CopyButton label="Copier" copied={copied === 'run'} onClick={() => copy('run', response.run_id, 'run-mlflow')} />
        </div>
        <CopyStatus message={message} />
        <p className="field-hint">
          La ROC-AUC mesure, de 0,5 (hasard) à 1 (parfait), la capacité du modèle à classer les prêts risqués avant les
          autres.
        </p>
      </section>
    </div>
  )
}
