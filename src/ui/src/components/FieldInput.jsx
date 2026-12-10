import { fieldId } from '../schema.js'
import { describeField } from '../validation.js'

// Un champ du formulaire : zone de saisie, ou liste déroulante quand le contrat fixe les valeurs.
// Les nombres sont saisis en texte (inputMode numérique) pour accepter 18,4 comme 18.4.
export default function FieldInput({ field, value, error, onChange, onBlur }) {
  const id = fieldId(field.name)
  const hint = describeField(field)
  const describedBy = [hint && `${id}-aide`, error && `${id}-erreur`].filter(Boolean).join(' ')

  const common = {
    id,
    name: field.name,
    value,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy || undefined,
    'aria-required': field.required || undefined,
    onChange: (event) => onChange(field.name, event.target.value),
    onBlur: () => onBlur(field.name),
  }

  return (
    <div className={error ? 'field field-error' : 'field'}>
      <label htmlFor={id}>
        {field.label}
        {!field.required && <span className="optional"> (facultatif)</span>}
      </label>
      {field.kind === 'select' ? (
        <select {...common}>
          <option value="">{field.required ? 'Choisir…' : 'Non renseigné'}</option>
          {field.options.map((option, position) => (
            <option key={String(option)} value={String(position)}>
              {String(option)}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...common}
          type="text"
          inputMode={field.kind === 'integer' ? 'numeric' : field.kind === 'number' ? 'decimal' : undefined}
        />
      )}
      {hint && (
        <p id={`${id}-aide`} className="hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-erreur`} className="error-message">
          {error}
        </p>
      )}
    </div>
  )
}
