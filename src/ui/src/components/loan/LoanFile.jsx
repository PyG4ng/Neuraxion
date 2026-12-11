// Écran 2 de la demande de prêt (A2 à A4) : le dossier, rempli par un exemple ou vierge.
// Les champs obligatoires sont visibles (les nombres à gauche, les valeurs permises à droite en
// tuiles), les facultatifs sont repliés. Tout vient de GET /schema, dans l'ordre du contrat.
import { useState } from 'react'
import { plural } from '../../format.js'
import { exampleLabel, layoutFields } from '../../schema.js'
import { Portrait, personOf } from '../Person.jsx'
import { ArrowLeft, ArrowRight, FieldErrorIcon, FoldIcon } from '../icons.jsx'
import Field from './Field.jsx'
import ScreenTitle from './ScreenTitle.jsx'
import TileGroup from './TileGroup.jsx'

export const OPTIONAL_FIELDS_ID = 'champs-facultatifs'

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

  const render = (field) =>
    field.kind === 'select' ? (
      <TileGroup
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

  return (
    <form
      className="screen file-screen"
      onSubmit={onSubmit}
      noValidate
      autoComplete="off"
      aria-labelledby="titre-dossier"
    >
      <div>
        <button type="button" className="back-link" onClick={onBack}>
          <ArrowLeft />
          Changer de dossier
        </button>
      </div>

      <div className="file-head">
        <Portrait person={personOf(profile)} label={name ? `Portrait du profil ${name}` : 'Dossier vierge'} />
        <div>
          <ScreenTitle id="titre-dossier" focus={focus}>
            {name ? `Dossier ${name}` : 'Nouveau dossier'}
          </ScreenTitle>
          <p className="lead">
            {name
              ? `Rempli avec l’exemple ${name}. Chaque valeur peut être modifiée.`
              : 'Toutes les valeurs sont à saisir.'}
          </p>
        </div>
      </div>

      <div className="card file-grid">
        <div className="file-numbers">{numbers.map(render)}</div>
        <div className="file-choices">{choices.map(render)}</div>
      </div>

      {optional.length > 0 && (
        <>
          <div>
            <button
              type="button"
              className="fold"
              aria-expanded={optionalOpen}
              aria-controls={OPTIONAL_FIELDS_ID}
              onClick={() => onToggleOptional(!optionalOpen)}
            >
              <FoldIcon open={optionalOpen} />
              <span>{foldLabel(optionalOpen, optional.length)}</span>
              {!optionalOpen && <span className="fold-note">{foldNote(optional, values, profile)}</span>}
            </button>
          </div>
          <div id={OPTIONAL_FIELDS_ID} className="card file-optional" hidden={!optionalOpen}>
            {optional.map(render)}
          </div>
        </>
      )}

      <div className="action-dock">
        <div className="action-bar">
          <button type="submit" className="btn btn-primary btn-lg" disabled={sending} aria-busy={sending || undefined}>
            {sending ? 'Envoi en cours…' : 'Estimer le risque'}
            <ArrowRight />
          </button>
          <button type="button" className="btn btn-link" onClick={onClear}>
            Effacer
          </button>
          {errorCount > 0 ? (
            <span role="alert" className="action-summary action-summary-error">
              <FieldErrorIcon size={18} />
              {plural(errorCount, 'champ')} à corriger avant l’envoi.
            </span>
          ) : (
            <span className="action-summary">{fieldCounts(numbers.length + choices.length, optional.length)}</span>
          )}
        </div>
      </div>
    </form>
  )
}

function foldLabel(open, count) {
  const verb = open ? 'Masquer' : 'Afficher'
  return count === 1 ? `${verb} le champ facultatif` : `${verb} les ${count} champs facultatifs`
}

// Petite note à côté du bouton replié : ce qui attend derrière.
function foldNote(optional, values, profile) {
  const filled = optional.filter((field) => (values[field.name] ?? '').trim() !== '').length
  if (filled === 0) return 'vides'
  if (filled === optional.length) return profile === null ? 'tous remplis' : 'déjà remplis par l’exemple'
  return `${filled} sur ${optional.length} remplis`
}

function fieldCounts(required, optional) {
  const first = `${plural(required, 'champ')} ${required === 1 ? 'obligatoire' : 'obligatoires'}`
  if (optional === 0) return first
  return `${first}, ${optional} ${optional === 1 ? 'facultatif' : 'facultatifs'}`
}
