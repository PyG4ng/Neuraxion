// Un champ à valeurs permises, en tuiles (écrans A2 et A4) : une petite image par valeur connue,
// une image neutre sinon. La tuile affiche un texte traduit, mais le bouton radio porte le code
// de l'API (debt_consolidation, RENT) : c'est lui qui part dans POST /predict.
import { valueLabel, tileIconName } from '../../labels.js'
import { fieldId } from '../../schema.js'
import { NeutralTileIcon, TileTick } from '../icons.jsx'
import { FieldError } from './Field.jsx'

// Icônes des tuiles, par nom de fichier (objet-car, logement-RENT...).
const TILE_ICONS = Object.fromEntries(
  Object.entries(import.meta.glob('../../drawings/tiles/*.svg', { eager: true, query: '?url', import: 'default' })).map(
    ([path, url]) => [path.split('/').pop().replace('.svg', ''), url],
  ),
)

/**
 * @param {object} props
 * @param {import('../../schema.js').Field} props.field  champ de type select
 * @param {string} props.value   position de la valeur choisie dans field.options, en texte ('' si aucune)
 * @param {string} [props.error]
 * @param {(name: string, text: string) => void} props.onChange
 */
export default function TileGroup({ field, value, error, onChange }) {
  const id = fieldId(field.name)
  const errorId = `${id}-erreur`
  // Un champ facultatif peut rester vide : sa première tuile le dit.
  const choices = [
    ...(field.required ? [] : [{ text: '', code: '', label: 'Non renseigné', icon: null }]),
    ...field.options.map((option, position) => ({
      text: String(position),
      code: String(option),
      label: valueLabel(field.name, option),
      icon: tileIconName(field.name, option),
    })),
  ]
  return (
    <fieldset className="tiles" aria-describedby={error ? errorId : undefined}>
      <legend className="field-label">{field.label}</legend>
      {error && <FieldError id={errorId}>{error}</FieldError>}
      <div className="tile-grid" data-invalid={error ? 'true' : undefined}>
        {choices.map((choice, index) => {
          const checked = value === choice.text
          return (
            <label key={choice.text} className="tile" data-checked={checked || undefined}>
              <input
                // Le premier bouton porte l'identifiant du champ : le focus y va quand le champ est en erreur.
                id={index === 0 ? id : undefined}
                type="radio"
                name={field.name}
                value={choice.code}
                checked={checked}
                aria-invalid={error ? true : undefined}
                onChange={() => onChange(field.name, choice.text)}
              />
              {choice.icon && TILE_ICONS[choice.icon] ? (
                <img src={TILE_ICONS[choice.icon]} alt="" width="36" height="28" />
              ) : (
                <NeutralTileIcon />
              )}
              <span className="tile-label">{choice.label}</span>
              {checked && <TileTick />}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
