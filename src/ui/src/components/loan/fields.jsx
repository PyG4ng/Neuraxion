// Les champs du dossier : zone de saisie pour un nombre ou un texte, cases à choix pour une
// variable à valeurs permises. Un champ en erreur porte aria-invalid, et son message est relié
// par aria-describedby.
import { valueLabel } from '../../labels.js'
import { fieldId } from '../../schema.js'
import { describeField } from '../../validation.js'
import { WarningIcon } from '../icons.jsx'

/** Message d'erreur d'un champ ou d'un groupe de choix, avec son pictogramme. */
export function FieldError({ id, children }) {
  return (
    <div id={id} className="field-error">
      <WarningIcon size={15} />
      {children}
    </div>
  )
}

/**
 * Nombre ou texte. Les nombres sont saisis en texte (inputMode numérique) pour accepter 18,4
 * comme 18.4.
 * @param {object} props
 * @param {import('../../schema.js').Field} props.field
 * @param {string} props.value      texte du champ
 * @param {string} [props.error]    message à afficher sous le champ
 * @param {(name: string, text: string) => void} props.onChange
 * @param {(name: string) => void} [props.onFocus]
 * @param {(name: string) => void} props.onBlur
 */
export function Field({ field, value, error, onChange, onFocus, onBlur }) {
  const id = fieldId(field.name)
  const hint = describeField(field)
  const describedBy = [error && `${id}-erreur`, hint && `${id}-aide`].filter(Boolean).join(' ')
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        {field.label}
      </label>
      <input
        id={id}
        name={field.name}
        className="field-input"
        type="text"
        inputMode={field.kind === 'integer' ? 'numeric' : field.kind === 'number' ? 'decimal' : undefined}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        aria-required={field.required || undefined}
        onChange={(event) => onChange(field.name, event.target.value)}
        onFocus={() => onFocus?.(field.name)}
        onBlur={() => onBlur(field.name)}
      />
      <div className="field-notes">
        {error && <FieldError id={`${id}-erreur`}>{error}</FieldError>}
        {hint && (
          <div id={`${id}-aide`} className="field-hint">
            {hint}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Variable à valeurs permises : une case par valeur. La case affiche un texte traduit, mais le
 * bouton radio porte le code de l'API (debt_consolidation, RENT) : c'est lui qui part dans
 * POST /predict.
 * @param {object} props
 * @param {import('../../schema.js').Field} props.field  champ de type select
 * @param {string} props.value   position de la valeur choisie dans field.options, en texte ('' si aucune)
 * @param {string} [props.error]
 * @param {(name: string, text: string) => void} props.onChange
 */
export function ChoiceGroup({ field, value, error, onChange }) {
  const id = fieldId(field.name)
  const errorId = `${id}-erreur`
  // Un champ facultatif peut rester vide : sa première case le dit.
  const choices = [
    ...(field.required ? [] : [{ text: '', code: '', label: 'Non renseigné' }]),
    ...field.options.map((option, position) => ({
      text: String(position),
      code: String(option),
      label: valueLabel(field.name, option),
    })),
  ]
  return (
    <fieldset className="choices" aria-describedby={error ? errorId : undefined}>
      <legend className="field-label">{field.label}</legend>
      {error && <FieldError id={errorId}>{error}</FieldError>}
      <div className="choice-grid">
        {choices.map((choice, index) => (
          <label key={choice.text} className="choice">
            <input
              // Le premier bouton porte l'identifiant du champ : le focus y va quand le champ est en erreur.
              id={index === 0 ? id : undefined}
              type="radio"
              name={field.name}
              value={choice.code}
              checked={value === choice.text}
              aria-invalid={error ? true : undefined}
              onChange={() => onChange(field.name, choice.text)}
            />
            <span>{choice.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
