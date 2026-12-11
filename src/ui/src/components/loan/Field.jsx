// Un champ du dossier : zone de saisie pour un nombre ou un texte (écrans A2 à A4).
// Les nombres sont saisis en texte (inputMode numérique) pour accepter 18,4 comme 18.4.
// Un champ en erreur porte aria-invalid, et son message est relié par aria-describedby.
import { fieldId } from '../../schema.js'
import { describeField } from '../../validation.js'
import { FieldErrorIcon } from '../icons.jsx'

/**
 * @param {object} props
 * @param {import('../../schema.js').Field} props.field
 * @param {string} props.value      texte du champ
 * @param {string} [props.error]    message à afficher sous le champ
 * @param {(name: string, text: string) => void} props.onChange
 * @param {(name: string) => void} [props.onFocus]
 * @param {(name: string) => void} props.onBlur
 */
export default function Field({ field, value, error, onChange, onFocus, onBlur }) {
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
      {error && <FieldError id={`${id}-erreur`}>{error}</FieldError>}
      {hint && (
        <div id={`${id}-aide`} className="field-hint">
          {hint}
        </div>
      )}
    </div>
  )
}

/** Message d'erreur d'un champ ou d'un groupe de tuiles, avec son icône. */
export function FieldError({ id, children }) {
  return (
    <div id={id} className="field-error">
      <FieldErrorIcon />
      {children}
    </div>
  )
}
