// Onglet Entraînement : choisir le préréglage et taper la clé, attendre, lire le verdict. Un seul
// temps à l'écran. La clé n'est gardée nulle part : le champ est vidé dès la requête partie.
import { useState } from 'react'
import { train } from '../../api.js'
import { errorMessage } from '../../messages.js'
import { servedModel } from '../../health.js'
import { DEFAULT_PRESET, checkTrainingKey, keyRefused, modelAtLaunch } from '../../training.js'
import PresetChoice from './PresetChoice.jsx'
import ServingLine from './ServingLine.jsx'
import TrainingResult from './TrainingResult.jsx'
import TrainingWait from './TrainingWait.jsx'

/**
 * @param {object} props
 * @param {import('../../health.js').Health} props.health
 * @param {() => Promise<import('../../health.js').Health>} props.onRefreshHealth  relit GET /health
 * @param {(entry: object) => void} [props.onTrained]  entraînement terminé, pour l'historique
 */
export default function TrainingTab({ health, onRefreshHealth, onTrained }) {
  // Temps affiché : choose (B1), waiting (B2), result (B3, B4).
  const [phase, setPhase] = useState('choose')
  const [moved, setMoved] = useState(false)
  const [preset, setPreset] = useState(DEFAULT_PRESET)
  const [trainingKey, setTrainingKey] = useState('')
  const [keyError, setKeyError] = useState(null)
  // Erreur de lancement qui ne vient pas de la clé (409, 500, API injoignable...).
  const [launchError, setLaunchError] = useState(null)
  // Change à chaque erreur de lancement : le champ de la clé reprend alors le focus.
  const [keyFocus, setKeyFocus] = useState(0)
  // Lancement en cours : {preset, startedAt}.
  const [run, setRun] = useState(null)
  // Réponse reçue : {response, before, after}.
  const [result, setResult] = useState(null)

  // focusTitle vaut false quand le champ de la clé doit recevoir le focus à la place du titre.
  function show(next, focusTitle = true) {
    setPhase(next)
    setMoved(focusTitle)
    if (focusTitle) setKeyFocus(0)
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
    // La clé est effacée dès que la requête part : elle ne reste ni dans le champ ni dans l'état.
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
    // Le voyant et la ligne Modèle en service sont relus après chaque entraînement. Après une
    // promotion, ils disent si l'API sert vraiment la nouvelle version (trainingVerdict).
    const after = servedModel(await onRefreshHealth())
    if (response) {
      setResult({ response, before, after })
      onTrained?.({ ...started, before, response, after, finishedAt: new Date() })
      show('result')
      return
    }
    refuse(errorMessage(error), { onKey: keyRefused(error) })
  }

  return (
    <div className="screen training-screen">
      <ServingLine health={health} />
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
          focus={moved}
        />
      )}
    </div>
  )
}
