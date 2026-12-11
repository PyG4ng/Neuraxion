// Temps 1 de l'entraînement (B1, B5) : choisir un préréglage et taper la clé. Une clé refusée
// (401, 403) s'affiche sous la clé ; les autres erreurs de lancement (409, 500, API injoignable...)
// sous le bouton, sans désigner la clé. Les deux gardent le message de l'API.
import { useEffect, useId, useRef } from 'react'
import defaultSvg from '../../drawings/preset-default.svg?raw'
import faibleSvg from '../../drawings/preset-faible.svg?raw'
import rapideSvg from '../../drawings/preset-rapide.svg?raw'
import { PRESETS } from '../../training.js'
import Drawing from '../Drawing.jsx'
import { FieldError } from '../loan/Field.jsx'
import ScreenTitle from '../loan/ScreenTitle.jsx'

const PRESET_DRAWINGS = { default: defaultSvg, rapide: rapideSvg, faible: faibleSvg }

/**
 * @param {object} props
 * @param {string} props.preset
 * @param {(preset: string) => void} props.onPreset
 * @param {string} props.trainingKey
 * @param {(key: string) => void} props.onKey
 * @param {string|null} props.keyError     clé refusée, avant l'envoi ou par l'API
 * @param {string|null} props.launchError  autre erreur de lancement
 * @param {(event: Event) => void} props.onLaunch
 * @param {number} props.keyFocus  change quand le champ de la clé doit reprendre le focus (erreur)
 * @param {boolean} props.focus     le titre prend le focus à l'arrivée
 */
export default function PresetChoice({
  preset,
  onPreset,
  trainingKey,
  onKey,
  keyError,
  launchError,
  onLaunch,
  keyFocus,
  focus,
}) {
  const keyId = useId()
  const keyInput = useRef(null)
  useEffect(() => {
    if (keyFocus > 0) keyInput.current?.focus()
  }, [keyFocus])
  const describedBy = [keyError && `${keyId}-erreur`, `${keyId}-aide`].filter(Boolean).join(' ')
  return (
    <form className="training-choice" onSubmit={onLaunch} noValidate autoComplete="off">
      <div>
        <ScreenTitle className="training-title" focus={focus}>
          Entraîner un nouveau modèle
        </ScreenTitle>
        <p className="training-lead">
          default montre une promotion avec le modèle du projet, faible montre un refus, et rapide fait un essai
          plus court avec un modèle un peu moins bon. Le nouveau modèle ne remplace celui en service que si sa
          ROC-AUC atteint le seuil de promotion.
        </p>
      </div>
      <div role="radiogroup" aria-label="Préréglage" className="preset-grid">
        {PRESETS.map((item) => {
          const checked = item.id === preset
          return (
            <div key={item.id} className="preset-card" data-checked={checked || undefined}>
              <h3 className="preset-name">
                <label>
                  <input
                    type="radio"
                    name="preset"
                    value={item.id}
                    checked={checked}
                    onChange={() => onPreset(item.id)}
                  />
                  {item.id}
                </label>
              </h3>
              <Drawing svg={PRESET_DRAWINGS[item.id]} className="preset-art" />
              <p className="preset-text">{item.description}</p>
            </div>
          )
        })}
      </div>
      <div className="card training-launch">
        <div className="training-key">
          <div className="field">
            <label htmlFor={keyId} className="field-label training-key-label">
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
        </div>
        <button type="submit" className="btn btn-primary btn-lg training-launch-button">
          Lancer l’entraînement
        </button>
      </div>
      {launchError && (
        <p className="error-message training-launch-error" role="alert">
          {launchError} La clé a été effacée&nbsp;: retapez-la pour relancer.
        </p>
      )}
    </form>
  )
}
