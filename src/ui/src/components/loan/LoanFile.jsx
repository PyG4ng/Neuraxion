// Écran 2 de la demande de prêt : le dossier, rempli par un exemple ou vierge. À gauche les
// champs (les obligatoires visibles, les facultatifs repliés), à droite l'avancement et l'envoi.
// Le corps de la requête, mis à jour à chaque saisie, est replié sous « Détail technique ».
// Tout vient de GET /schema, dans l'ordre du contrat.
import { useId, useState } from 'react'
import { plural } from '../../format.js'
import { exampleLabel, layoutFields } from '../../schema.js'
import { checkField } from '../../validation.js'
import { ScreenTitle } from '../common.jsx'
import { ArrowLeft, ArrowRight, Chevron, WarningIcon } from '../icons.jsx'
import { magnetic } from '../motion.jsx'
import { ChoiceGroup, Field } from './fields.jsx'

export const OPTIONAL_FIELDS_ID = 'champs-facultatifs'

// Périmètre de l'anneau d'avancement (rayon 52).
const RING = 2 * Math.PI * 52

/**
 * @param {object} props
 * @param {import('../../schema.js').Field[]} props.fields
 * @param {string|null} props.profile  exemple de départ, null pour un dossier vierge
 * @param {Object<string, string>} props.values
 * @param {Object<string, string>} props.errors
 * @param {boolean} props.sending
 * @param {boolean} props.optionalOpen   champs facultatifs dépliés
 * @param {(open: boolean) => void} props.onToggleOptional
 * @param {(name: string, text: string) => void} props.onChange
 * @param {(name: string) => void} props.onFocus  entrée dans un champ (espaces retirées)
 * @param {(name: string) => void} props.onBlur
 * @param {(event: Event) => void} props.onSubmit
 * @param {() => void} props.onClear
 * @param {() => void} props.onBack
 * @param {boolean} props.focus  le titre prend le focus à l'arrivée
 */
export default function LoanFile({
  fields,
  profile,
  values,
  errors,
  sending,
  optionalOpen,
  onToggleOptional,
  onChange,
  onFocus,
  onBlur,
  onSubmit,
  onClear,
  onBack,
  focus,
}) {
  const { numbers, choices, optional } = layoutFields(fields)
  const errorCount = Object.keys(errors).length
  const name = profile === null ? null : exampleLabel(profile)
  const outgoing = outgoingBody(fields, values)
  const done = outgoing.requiredDone / Math.max(1, outgoing.requiredTotal)
  const [requestOpen, setRequestOpen] = useState(false)
  const requestId = useId()

  const render = (field) =>
    field.kind === 'select' ? (
      <ChoiceGroup
        key={field.name}
        field={field}
        value={values[field.name] ?? ''}
        error={errors[field.name]}
        onChange={onChange}
      />
    ) : (
      <Field
        key={field.name}
        field={field}
        value={values[field.name] ?? ''}
        error={errors[field.name]}
        onChange={onChange}
        onFocus={onFocus}
        onBlur={onBlur}
      />
    )

  // Ctrl + Entrée envoie le dossier depuis n'importe quel champ.
  function submitOnShortcut(event) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      event.currentTarget.requestSubmit()
    }
  }

  return (
    <form
      className="screen file-screen"
      onSubmit={onSubmit}
      onKeyDown={submitOnShortcut}
      noValidate
      autoComplete="off"
      aria-labelledby="titre-dossier"
    >
      <div className="file-head rise">
        <button type="button" className="back-link" onClick={onBack}>
          <ArrowLeft size={16} />
          Changer de dossier
        </button>
        <ScreenTitle id="titre-dossier" focus={focus}>
          {name ? (
            <>
              Dossier <em>{name}</em>
            </>
          ) : (
            'Nouveau dossier'
          )}
        </ScreenTitle>
        <p className="lead">
          {name
            ? `Rempli avec l’exemple ${name}. Chaque valeur peut être modifiée.`
            : 'Toutes les valeurs sont à saisir.'}
        </p>
      </div>

      <div className="file-body" data-sending={sending || undefined}>
        <div className="file-fields">
          <section className="card file-section rise" style={{ '--i': 1 }} aria-label="Champs obligatoires">
            <div className="file-numbers">{numbers.map(render)}</div>
            {choices.map(render)}
          </section>

          {optional.length > 0 && (
            <section className="card file-section file-optional rise" style={{ '--i': 2 }}>
              <button
                type="button"
                className="fold"
                aria-expanded={optionalOpen}
                aria-controls={OPTIONAL_FIELDS_ID}
                onClick={() => onToggleOptional(!optionalOpen)}
              >
                <span>
                  {optional.length === 1 ? 'Le champ facultatif' : `Les ${optional.length} champs facultatifs`}
                </span>
                <span className="fold-note">{foldNote(optional, values, profile)}</span>
                <Chevron open={optionalOpen} />
              </button>
              <div id={OPTIONAL_FIELDS_ID} className="file-numbers" hidden={!optionalOpen}>
                {optional.map(render)}
              </div>
            </section>
          )}
        </div>

        <aside className="card send rise" style={{ '--i': 2 }} aria-label="Envoi du dossier">
          <div className="send-progress">
            <svg className="send-ring" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
              <circle className="send-ring-track" cx="60" cy="60" r="52" />
              <circle
                className="send-ring-value"
                cx="60"
                cy="60"
                r="52"
                data-full={done === 1 || undefined}
                style={{ strokeDasharray: RING, strokeDashoffset: RING * (1 - done) }}
              />
            </svg>
            <p className="send-count">
              <b>
                {outgoing.requiredDone}
                <span>/{outgoing.requiredTotal}</span>
              </b>
              champs obligatoires remplis
            </p>
          </div>
          {errorCount > 0 ? (
            <p role="alert" className="field-error">
              <WarningIcon size={15} />
              {plural(errorCount, 'champ')} à corriger avant l’envoi.
            </p>
          ) : (
            <p className="field-hint">Un champ facultatif laissé vide ne part pas.</p>
          )}
          <button
            type="submit"
            className="btn btn-primary btn-lg magnetic"
            disabled={sending}
            aria-busy={sending || undefined}
            {...magnetic}
          >
            {sending ? 'Analyse en cours…' : 'Estimer le risque'}
            {sending ? <span className="spinner" aria-hidden="true" /> : <ArrowRight />}
          </button>
          <div className="send-foot">
            <button type="button" className="btn btn-quiet btn-sm" onClick={onClear}>
              Effacer
            </button>
            <span className="field-hint">
              <span className="kbd">Ctrl</span> + <span className="kbd">Entrée</span> pour envoyer
            </span>
          </div>

          <div className="send-request">
            <button
              type="button"
              className="fold"
              aria-expanded={requestOpen}
              aria-controls={requestId}
              onClick={() => setRequestOpen(!requestOpen)}
            >
              <span>Détail technique</span>
              <span className="fold-note">la requête envoyée</span>
              <Chevron open={requestOpen} />
            </button>
            <div id={requestId} hidden={!requestOpen}>
              <p className="send-route">
                <code>POST /predict</code>
              </p>
              <pre className="code-box send-body" aria-label="Corps de la requête">
                {'{\n'}
                {Object.entries(outgoing.body).map(([key, value], index, all) => (
                  <span key={key} className="send-line">
                    {'  '}
                    <span className="json-key">"{key}"</span>: <span className="json-value">{JSON.stringify(value)}</span>
                    {index < all.length - 1 ? ',' : ''}
                    {'\n'}
                  </span>
                ))}
                {'}'}
              </pre>
            </div>
          </div>
        </aside>
      </div>
    </form>
  )
}

// Le corps que POST /predict recevrait maintenant : les valeurs déjà valables, converties comme à
// l'envoi (validation.js). Un champ vide ou refusé n'y figure pas.
function outgoingBody(fields, values) {
  const body = {}
  let requiredDone = 0
  let requiredTotal = 0
  for (const field of fields) {
    const { value, error } = checkField(field, values[field.name])
    const usable = !error && value !== undefined
    if (usable) body[field.name] = value
    if (field.required) {
      requiredTotal += 1
      if (usable) requiredDone += 1
    }
  }
  return { body, requiredDone, requiredTotal }
}

// Petite note à côté du bouton replié : ce qui attend derrière.
function foldNote(optional, values, profile) {
  const filled = optional.filter((field) => (values[field.name] ?? '').trim() !== '').length
  if (filled === 0) return 'vides'
  if (filled === optional.length) return profile === null ? 'tous remplis' : 'déjà remplis par l’exemple'
  return `${filled} sur ${optional.length} remplis`
}
