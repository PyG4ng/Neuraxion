// Espace technique, pour l'équipe qui gère le modèle. En haut, le parcours d'un modèle candidat,
// en trois stations : le candidat (préréglage choisi, puis temps écoulé, puis sa métrique), la
// barre à franchir (seuil de promotion) et le modèle en service (GET /health, lien vers MLflow).
// En dessous, le pupitre : préréglage, clé, lancement (POST /train), puis les entraînements de la
// séance. La clé part dans l'en-tête X-API-Key, puis elle est effacée : rien ne la garde.
import { useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { SIMULATED, train } from '../../api.js'
import { formatElapsed, formatMetric, formatPercent, formatTime } from '../../format.js'
import { servedModel, statusRows } from '../../health.js'
import { errorMessage } from '../../messages.js'
import { burst } from '../../scene/burst.js'
import { prefersReducedMotion, pulseField } from '../../scene/RiskField.jsx'
import {
  DEFAULT_PRESET,
  PRESETS,
  candidateStop,
  checkTrainingKey,
  keyRefused,
  modelAtLaunch,
  presetLabel,
  servedMetric,
  trainingVerdict,
} from '../../training.js'
import { CopyButton, CopyStatus, ScreenTitle, SimulatedMark, useCopy } from '../common.jsx'
import { ArrowRight, ExternalIcon, RefreshIcon, StatusIcon, WarningIcon } from '../icons.jsx'
import { Count, SplitText } from '../motion.jsx'
import { useReveal } from '../Rule.jsx'
import { FieldError } from '../loan/fields.jsx'

// Durées du verdict, en millisecondes : la métrique défile (SCORE_MS), le candidat va jusqu'à la
// barre (CROSS_MS), puis, s'il la franchit, jusqu'au modèle en service (DOCK_MS). Les deux dernières
// sont passées à model.css par --cross et --dock.
const SCORE_MS = 1400
const CROSS_MS = 750
const DOCK_MS = 650

/**
 * @param {object} props
 * @param {import('react').Ref<{prepare: (preset: string) => void}>} props.ref
 *   prepare : choisit un préréglage et place le curseur dans la clé, pour la visite guidée
 * @param {import('../../health.js').Health} props.health
 * @param {boolean} props.checking  une lecture de GET /health est en cours
 * @param {() => Promise<import('../../health.js').Health>} props.onRefreshHealth
 * @param {(run: object) => void} props.onTrained  entraînement terminé, pour le suivi
 * @param {(mood: 'idle'|'training'|'approve'|'reject') => void} props.onMood  ambiance du fond animé
 * @param {import('../../history.js').TrainingEntry[]} props.trainings  entraînements de la séance
 * @param {string|null} props.mlflowUrl  page du modèle dans MLflow, null en mode simulé
 * @param {boolean} props.active  l'Espace technique est affiché : ses chiffres défilent à l'arrivée
 */
export default function ModelSpace({
  ref,
  health,
  checking,
  onRefreshHealth,
  onTrained,
  onMood,
  trainings,
  mlflowUrl,
  active,
}) {
  // choose : aucun candidat ; waiting : entraînement en cours ; result : verdict du dernier candidat.
  const [phase, setPhase] = useState('choose')
  const [preset, setPreset] = useState(DEFAULT_PRESET)
  const [trainingKey, setTrainingKey] = useState('')
  const [keyError, setKeyError] = useState(null)
  // Erreur de lancement qui ne vient pas de la clé (409, 500, API injoignable...).
  const [launchError, setLaunchError] = useState(null)
  // Change quand la clé doit reprendre le focus (erreur, ou étape de la visite guidée).
  const [keyFocus, setKeyFocus] = useState(0)
  const [run, setRun] = useState(null)
  const [result, setResult] = useState(null)
  // Temps du verdict : score (la métrique défile), cross (le candidat va vers la barre), gate (la
  // barre s'ouvre ou reste fermée), dock (le modèle en service change, ou reste).
  const [beat, setBeat] = useState('score')
  const stage = useRef(null)

  const promoted = result?.response.status === 'promoted'
  const decided = phase === 'result' && (beat === 'gate' || beat === 'dock')

  useEffect(() => {
    onMood(phase === 'waiting' ? 'training' : decided ? (promoted ? 'approve' : 'reject') : 'idle')
  }, [phase, decided])

  // Quand la métrique s'arrête (Score), le candidat part vers la barre. S'il la franchit, il va
  // ensuite jusqu'au modèle en service, même refusé : il s'arrête alors devant lui (candidateStop).
  useEffect(() => {
    if (phase !== 'result' || beat === 'score' || beat === 'dock') return undefined
    const toService = candidateStop(trainingVerdict(result.response, result.before, result.after)) !== 'gate'
    const timer =
      beat === 'cross'
        ? setTimeout(() => setBeat('gate'), CROSS_MS)
        : setTimeout(() => setBeat('dock'), toService ? DOCK_MS : 0)
    return () => clearTimeout(timer)
  }, [phase, beat])

  // Le bouton de lancement est sous le parcours : au départ, la page remonte pour montrer le candidat.
  // Le parcours prend le focus, que le bouton désactivé ne peut plus garder.
  useEffect(() => {
    if (phase !== 'waiting') return
    stage.current.focus({ preventScroll: true })
    stage.current.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  }, [phase])

  // La clé ne reste pas dans un champ caché : elle est effacée quand on quitte l'Espace technique.
  // Une demande de focus qui n'a pas servi est oubliée aussi.
  useEffect(() => {
    if (active) return
    setTrainingKey('')
    setKeyFocus(0)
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

  // Le champ de la clé, vidé au départ de la requête, reprend le focus pour la retaper ; il n'est
  // marqué en erreur que si c'est la clé qui est refusée.
  function refuse(message, { onKey = true } = {}) {
    setKeyError(onKey ? message : null)
    setLaunchError(onKey ? null : message)
    setKeyFocus((count) => count + 1)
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
    setPhase('waiting')
    // Le modèle en service est relu au lancement (modelAtLaunch) : le verdict dit quelle version
    // la nouvelle remplace.
    const before = modelAtLaunch(servedModel(await onRefreshHealth()), servedModel(health))
    let response = null
    let error = null
    try {
      response = await train(started.preset, key)
    } catch (caught) {
      error = caught
    }
    // Le voyant et le modèle en service sont relus après chaque entraînement. Après une promotion,
    // ils disent si l'API sert vraiment la nouvelle version (trainingVerdict).
    const after = servedModel(await onRefreshHealth())
    if (response) {
      setBeat('score')
      setResult({ response, before, after })
      onTrained({ ...started, before, response, after, finishedAt: new Date() })
      setPhase('result')
      return
    }
    setPhase('choose')
    refuse(errorMessage(error), { onKey: keyRefused(error) })
  }

  return (
    <div className="screen model-screen">
      <div className="model-head rise">
        <p className="chip">Espace technique · clé demandée pour entraîner</p>
        <h1 className="screen-title">
          <SplitText text="Changer le modèle" />{' '}
          <em>
            <SplitText text="en service" start={15} />
          </em>
        </h1>
        <p className="lead">
          Un modèle candidat est entraîné, puis mesuré sur les prêts de 2014. Il ne remplace le modèle en service que
          s’il franchit la barre, puis fait mieux que lui.
        </p>
      </div>
      <Stage
        ref={stage}
        phase={phase}
        beat={beat}
        preset={preset}
        run={run}
        result={result}
        onScored={() => setBeat(prefersReducedMotion() ? 'dock' : 'cross')}
        health={health}
        checking={checking}
        onRefresh={onRefreshHealth}
        trainings={trainings}
        mlflowUrl={mlflowUrl}
        active={active}
      />
      <Desk
        preset={phase === 'waiting' ? run.preset : preset}
        onPreset={(chosen) => {
          setPreset(chosen)
          // Un autre préréglage, c'est un autre candidat : le parcours repart de son début.
          if (phase === 'result') setPhase('choose')
        }}
        trainingKey={trainingKey}
        onKey={(value) => {
          setTrainingKey(value)
          if (keyError) setKeyError(null)
        }}
        keyError={keyError}
        launchError={launchError}
        onLaunch={launch}
        keyFocus={keyFocus}
        busy={phase === 'waiting'}
        active={active}
      />
      <TrainingTable trainings={trainings} mlflowUrl={mlflowUrl} />
    </div>
  )
}

/**
 * Le parcours du candidat. state dit où il en est : idle (pas entraîné), training, scoring (sa
 * métrique défile), crossing (il va vers la barre), opening (promu, il passe la barre), promoted
 * (il est en service), passed (promu, mais l'API ne le sert pas : il s'arrête après la barre),
 * refused (sous le seuil : il reste devant la barre), contending (refusé au-dessus du seuil : il
 * passe la barre), puis held (il reste devant le modèle en service). candidateStop (training.js)
 * choisit entre refused et contending. model.css anime chaque état.
 */
function Stage({
  ref,
  phase,
  beat,
  preset,
  run,
  result,
  onScored,
  health,
  checking,
  onRefresh,
  trainings,
  mlflowUrl,
  active,
}) {
  const verdict = phase === 'result' ? trainingVerdict(result.response, result.before, result.after) : null
  const decided = verdict !== null && (beat === 'gate' || beat === 'dock')
  let state = 'idle'
  if (phase === 'waiting') state = 'training'
  else if (verdict) {
    const stop = candidateStop(verdict)
    if (beat === 'score') state = 'scoring'
    else if (beat === 'cross') state = 'crossing'
    else if (stop === 'gate') state = 'refused'
    else if (stop === 'served') state = beat === 'dock' ? 'held' : 'contending'
    else if (!verdict.served) state = 'passed'
    else state = beat === 'dock' ? 'promoted' : 'opening'
  }

  const gate = useRef(null)
  const dock = useRef(null)
  useEffect(() => {
    // Décor du verdict : une onde part de la barre, puis du modèle en service quand le candidat y
    // arrive ; des éclats s'il est mis en service.
    if (!active || prefersReducedMotion()) return
    const atGate = state === 'opening' || state === 'passed' || state === 'refused' || state === 'contending'
    const atDock = state === 'promoted' || state === 'held'
    const mark = atDock ? dock.current : atGate ? gate.current : null
    if (!mark) return
    const box = mark.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    pulseField(x, y)
    if (state === 'promoted') burst(x, y)
  }, [state])

  // Le seuil de promotion n'est pas dans GET /health : il vient du verdict affiché, sinon du dernier
  // entraînement de la séance.
  const lastResponse = verdict ? result.response : trainings.at(-1)?.response
  const threshold = lastResponse ? formatMetric(lastResponse.promotion_threshold) : null
  let gateText = 'Le candidat la franchit si sa ROC-AUC l’atteint. Il doit ensuite faire mieux que le modèle en service.'
  if (decided && verdict.promoted) gateText = 'Le candidat passe.'
  else if (decided && verdict.refusal === 'champion') {
    gateText = `Le candidat l’atteint, mais ne fait pas mieux que le modèle en service (${verdict.championMetric}).`
  } else if (decided && verdict.refusal === 'contract') {
    // docs/api.md : un modèle dont les variables diffèrent du contrat est refusé même au-dessus du seuil.
    gateText = 'Le candidat l’atteint, mais il est refusé\u00a0: ses variables ne sont pas celles du contrat.'
  } else if (decided) gateText = 'Le candidat ne passe pas.'
  else if (!threshold) gateText = `Sa valeur s’affiche au premier résultat. ${gateText}`

  // Jusqu'à l'arrivée du candidat, la station montre le modèle qui servait au lancement.
  const waitingAtDock = verdict !== null && beat !== 'dock'
  const model = waitingAtDock ? result.before : health.model
  const metric = servedMetric(model, trainings)
  let missing = 'Inconnu, l’API n’a pas répondu'
  if ((waitingAtDock ? model : servedModel(health)) === null) missing = 'Aucun modèle en service'
  else if (health.state === 'checking') missing = 'Vérification…'

  return (
    <section
      ref={ref}
      className="stage rise"
      style={{ '--i': 1, '--cross': `${CROSS_MS}ms`, '--dock': `${DOCK_MS}ms` }}
      aria-label="Parcours du modèle candidat"
      tabIndex={-1}
      data-state={state}
    >
      <div className="stage-path">
        <div className="stage-track" aria-hidden="true">
          <span className="stage-token" />
        </div>
        <ol className="stations">
          <li className="station station-candidate">
            <span className="station-step">
              <b>1</b>Le candidat
            </span>
            <span className="station-mark orb-mark" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <Candidate
              phase={phase}
              preset={preset}
              run={run}
              result={result}
              verdict={verdict}
              onScored={onScored}
            />
          </li>
          <li className="station station-gate">
            <span className="station-step">
              <b>2</b>La barre à franchir
            </span>
            <span ref={gate} className="station-mark gate-mark" aria-hidden="true">
              <span />
              <span />
            </span>
            <div className="station-body">
              <span className="station-label">Seuil de promotion</span>
              {threshold ? (
                <span className="station-value">{threshold}</span>
              ) : (
                <span className="station-value" data-text>
                  Fixé par l’API
                </span>
              )}
              <span className="station-sub">{gateText}</span>
            </div>
          </li>
          <li className="station station-served">
            <span className="station-step">
              <b>3</b>En service
            </span>
            <span ref={dock} className="station-mark dock-mark" data-empty={!model || undefined} aria-hidden="true">
              <span />
            </span>
            {model ? (
              <div className="station-body">
                <span className="station-label">{model.name}</span>
                <span className="station-value served-version">
                  Version{' '}
                  {/^\d+$/.test(model.version) ? <Count value={Number(model.version)} active={active} /> : model.version}
                </span>
                <dl className="served-facts">
                  <div>
                    <dt>Seuil de décision</dt>
                    <dd>{formatPercent(model.decision_threshold)}</dd>
                  </div>
                  {metric && (
                    <div>
                      <dt>{metric.label}</dt>
                      <dd>{metric.value}</dd>
                    </div>
                  )}
                </dl>
                {!metric && mlflowUrl && <span className="station-sub">Sa ROC-AUC se lit dans MLflow.</span>}
              </div>
            ) : (
              <div className="station-body">
                <span className="station-value" data-text>
                  {missing}
                </span>
              </div>
            )}
          </li>
        </ol>
      </div>
      {decided && <StageVerdict verdict={verdict} runId={result.response.run_id} />}
      <div className="stage-foot">
        <ul className="stage-rows">
          {statusRows(health).rows.map((row) => (
            <li key={row.text} data-state={row.state}>
              <StatusIcon state={row.state} />
              {row.text}
            </li>
          ))}
        </ul>
        <div className="stage-actions">
          {mlflowUrl && (
            <a className="btn btn-sm" href={mlflowUrl} target="_blank" rel="noopener noreferrer">
              Ouvrir dans MLflow
              <ExternalIcon size={14} />
            </a>
          )}
          <button type="button" className="btn btn-sm btn-lime" onClick={() => onRefresh()} disabled={checking}>
            <RefreshIcon size={14} />
            Actualiser
          </button>
        </div>
      </div>
    </section>
  )
}

// La première station : le préréglage choisi, puis le temps écoulé, puis la métrique du candidat.
function Candidate({ phase, preset, run, result, verdict, onScored }) {
  if (phase === 'waiting') {
    return (
      <div className="station-body">
        <span className="station-label">Temps écoulé</span>
        <Elapsed startedAt={run.startedAt} />
        <span className="station-sub">
          Entraînement «&nbsp;{presetLabel(run.preset)}&nbsp;» lancé à {formatTime(run.startedAt)}. La réponse arrive
          d’un coup, à la fin&nbsp;: les demandes et le suivi restent utilisables.
        </span>
      </div>
    )
  }
  if (verdict) {
    return (
      <div className="station-body">
        <span className="station-label">{verdict.metricLabel}</span>
        <Score
          key={run.startedAt.getTime()}
          value={result.response.metric_value}
          text={verdict.metric}
          onLanded={onScored}
        />
        <span className="station-sub">Candidat du préréglage «&nbsp;{presetLabel(run.preset)}&nbsp;».</span>
      </div>
    )
  }
  return (
    <div className="station-body">
      <span className="station-label">Préréglage choisi</span>
      <span className="station-value" data-text>
        {presetLabel(preset)}
      </span>
      <span className="station-sub">Pas encore entraîné.</span>
    </div>
  )
}

// L'API ne répond qu'à la fin : l'attente ne montre que le temps écoulé, pas une progression.
function Elapsed({ startedAt }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <span role="timer" aria-label="Temps écoulé" className="station-value">
      {formatElapsed(now - startedAt.getTime())}
    </span>
  )
}

// Une ROC-AUC de 0,5 est celle du hasard : la métrique du candidat défile à partir de là. À
// l'arrivée, c'est le texte exact du verdict.
const CHANCE = 0.5

function Score({ value, text, onLanded }) {
  const [animate] = useState(() => !prefersReducedMotion())
  const { progress, landed } = useReveal(animate, { delay: 250, duration: SCORE_MS })
  useEffect(() => {
    if (landed) onLanded()
    // Une seule fois, quand la métrique s'arrête.
  }, [landed])
  const start = Math.min(CHANCE, value)
  return (
    <span className="station-value" aria-hidden={!landed || undefined}>
      {landed ? text : formatMetric(start + progress * (value - start))}
    </span>
  )
}

// Le verdict en toutes lettres, sous le parcours. Il n'existe que quand le candidat arrive à la barre :
// son titre prend alors le focus, et un lecteur d'écran l'annonce au moment où il se voit.
function StageVerdict({ verdict, runId }) {
  const { copied, message, copy } = useCopy()
  return (
    <div className="stage-verdict">
      <div>
        <ScreenTitle className="stage-verdict-title" level={2} focus>
          {verdict.title}
        </ScreenTitle>
        <p className="stage-verdict-text">{verdict.sentence}</p>
        {verdict.warning && (
          <p className="verdict-warning" role="alert">
            <WarningIcon size={16} />
            {verdict.warning}
          </p>
        )}
        {SIMULATED && <SimulatedMark />}
      </div>
      <dl className="stage-verdict-facts">
        {verdict.decisionThreshold && (
          <div>
            <dt>Nouveau seuil de décision</dt>
            <dd>{verdict.decisionThreshold}</dd>
          </div>
        )}
        <div>
          <dt>Run MLflow</dt>
          <dd className="stage-run">
            <code id="run-mlflow">{runId}</code>
            <CopyButton label="Copier" copied={copied === 'run'} onClick={() => copy('run', runId, 'run-mlflow')} />
          </dd>
        </div>
      </dl>
      <CopyStatus message={message} />
    </div>
  )
}

// Le pupitre : préréglage, clé, lancement. Une clé refusée (401, 403) s'affiche sous la clé ; les
// autres erreurs de lancement (409, 500, API injoignable...) sous le bouton, sans désigner la clé.
// Les deux gardent le message de l'API. Pendant un entraînement, le pupitre est figé.
function Desk({ preset, onPreset, trainingKey, onKey, keyError, launchError, onLaunch, keyFocus, busy, active }) {
  const keyId = useId()
  const keyInput = useRef(null)
  // La visite guidée demande le focus avant que l'Espace technique soit affiché : il est donné à
  // l'arrivée, un champ caché ne pouvant pas le prendre.
  useEffect(() => {
    if (keyFocus > 0 && active) keyInput.current?.focus()
  }, [keyFocus, active])
  const describedBy = [keyError && `${keyId}-erreur`, `${keyId}-aide`].filter(Boolean).join(' ')
  return (
    <form className="desk" onSubmit={onLaunch} noValidate autoComplete="off">
      <div className="rise" style={{ '--i': 2 }}>
        <h2 className="section-title">Entraîner un candidat</h2>
        <p className="lead">Choisissez un préréglage, tapez la clé, lancez. Le candidat suit le parcours ci-dessus.</p>
      </div>
      <fieldset className="desk-fields" disabled={busy}>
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
              <span className="preset-name">{item.label}</span>
              <code className="preset-id">{item.id}</code>
              <span className="preset-text">{item.description}</span>
              <span className="preset-expected" data-expected={item.expected}>
                <span>
                  Attendu&nbsp;: {item.expected}
                  <span className="preset-why">{item.why}</span>
                </span>
              </span>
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
              {SIMULATED
                ? 'En mode simulé, n’importe quelle clé convient.'
                : 'C’est la valeur de TRAIN_API_KEY sur le serveur.'}{' '}
              Tapée à chaque lancement, effacée ensuite, jamais gardée.
            </div>
          </div>
          <button type="submit" className="btn btn-primary btn-lg">
            {busy ? 'Entraînement en cours…' : 'Lancer l’entraînement'}
            {!busy && <ArrowRight />}
          </button>
          {launchError && (
            <p className="error-message training-launch-error" role="alert">
              {launchError} La clé a été effacée&nbsp;: retapez-la pour relancer.
            </p>
          )}
        </div>
      </fieldset>
    </form>
  )
}

// Les entraînements lancés depuis l'ouverture de la page. L'API ne liste pas les entraînements
// passés : ceux d'avant sont dans MLflow.
function TrainingTable({ trainings, mlflowUrl }) {
  return (
    <section className="training-history" aria-labelledby="titre-entrainements">
      <h2 id="titre-entrainements" className="section-title">
        Entraînements de la séance
      </h2>
      {trainings.length === 0 ? (
        <p className="muted">Aucun entraînement terminé depuis l’ouverture de la page.</p>
      ) : (
        <div className="card training-table-box">
          <table className="training-table">
            <thead>
              <tr>
                <th scope="col">Heure</th>
                <th scope="col">Entraînement</th>
                <th scope="col">Métrique</th>
                <th scope="col">Résultat</th>
                <th scope="col">Version en service ensuite</th>
              </tr>
            </thead>
            <tbody>
              {trainings.map((entry) => {
                const verdict = trainingVerdict(entry.response, entry.before, entry.after)
                return (
                  <tr key={entry.id}>
                    <td>{formatTime(entry.at)}</td>
                    <td>
                      {presetLabel(entry.preset)} <code className="preset-id">{entry.preset}</code>
                    </td>
                    <td>
                      {verdict.metric} <span className="muted">· {verdict.metricLabel}</span>
                    </td>
                    <td className="training-outcome" data-promoted={verdict.promoted}>
                      {verdict.promoted ? 'Promu' : 'Refusé'}
                    </td>
                    <td>{servedVersion(entry.version)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="field-hint">
        La ROC-AUC mesure, de 0,5 (hasard) à 1 (parfait), la capacité du modèle à classer les prêts risqués avant les
        autres. Ce tableau n’est gardé que dans cette page.{' '}
        {mlflowUrl ? 'Les entraînements d’avant sont dans MLflow.' : 'En mode simulé, il n’y a pas de MLflow.'}
      </p>
    </section>
  )
}

// Version en service après un entraînement (TrainingEntry, history.js).
function servedVersion(version) {
  if (version === undefined) return 'Inconnue'
  return version === null ? 'Aucune' : `Version ${version}`
}
