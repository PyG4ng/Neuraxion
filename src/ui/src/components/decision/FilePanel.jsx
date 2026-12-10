// Onglet Le dossier (A8) : les valeurs envoyées à l'API, dans l'ordre du schéma, en trois
// tableaux. Un champ facultatif laissé vide s'affiche « Non renseigné ».
import { formatFieldValue } from '../../format.js'
import { exampleLabel } from '../../schema.js'

const COLUMNS = 3

/**
 * @param {object} props
 * @param {string} props.id
 * @param {import('../../schema.js').Field[]} props.fields
 * @param {object} props.payload   corps envoyé à POST /predict
 * @param {string|null} props.profile
 */
export default function FilePanel({ id, fields, payload, profile }) {
  const titleId = `${id}-titre`
  const perColumn = Math.ceil(fields.length / COLUMNS)
  const columns = Array.from({ length: COLUMNS }, (_, index) =>
    fields.slice(index * perColumn, (index + 1) * perColumn),
  ).filter((column) => column.length > 0)
  return (
    <section id={id} className="card decision-panel file-panel" aria-labelledby={titleId}>
      <h2 id={titleId} className="panel-title">
        {profile === null
          ? 'Valeurs envoyées à l’API, sans exemple de départ'
          : `Valeurs envoyées à l’API, exemple de départ : ${exampleLabel(profile)}`}
      </h2>
      <div className="file-panel-columns">
        {columns.map((column) => (
          <table key={column[0].name} className="values-table">
            <tbody>
              {column.map((field) => (
                <tr key={field.name}>
                  <th scope="row">{field.label}</th>
                  <td>{formatFieldValue(field, payload[field.name] ?? null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </section>
  )
}
