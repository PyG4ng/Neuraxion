// Partie Suivi de l'agent : les demandes de la séance en chiffres, en un graphique (chaque
// probabilité face au seuil), le journal des demandes, et le détail de la demande choisie. Les
// entraînements n'y sont pas : ils sont dans l'Espace technique. Gardé seulement dans la page.
import { useId, useState } from 'react'
import { formatPercent, formatTime } from '../../format.js'
import { pointDetail, pointSummary } from '../../history.js'
import { CHART, chartColumns, chartY } from '../../sessionChart.js'
import { CopyButton, CopyStatus, ScreenTitle, useCopy } from '../common.jsx'
import { ArrowRight } from '../icons.jsx'
import { Count, SplitText } from '../motion.jsx'

/**
 * @param {object} props
 * @param {import('../../history.js').PredictionEntry[]} props.entries  demandes de la séance, dans
 *   l'ordre d'arrivée
 * @param {Record<string, {feedback: 'agree'|'disagree', comment: string|null}>} props.feedbacks  avis et commentaire,
 *   par identifiant d'inférence
 * @param {() => void} props.onClear
 * @param {(prediction: object) => void} props.onReopen  réaffiche une décision dans la partie Demande de prêt
 * @param {() => void} props.onNew  ouvre la partie Demande de prêt
 * @param {boolean} props.active  la partie Suivi est affichée : ses totaux défilent à l'arrivée
 */
export default function HistoryTab({ entries, feedbacks, onClear, onReopen, onNew, active }) {
  const [chosenId, setChosenId] = useState(null)
  const titleId = useId()
  // Sans choix, le dernier point est montré.
  const chosen = entries.find((entry) => entry.id === chosenId) ?? entries.at(-1) ?? null
  const feedbackOf = (entry) => feedbacks[entry.prediction.response.inference_id]

  function clear() {
    onClear()
    setChosenId(null)
    document.getElementById(titleId)?.focus()
  }

  return (
    <div className="screen history-screen">
      <div className="history-head rise">
        <div>
          <ScreenTitle id={titleId}>
            <SplitText text="Le suivi" />{' '}
            <em>
              <SplitText text="de la séance" start={7} />
            </em>
          </ScreenTitle>
          <p className="lead">Gardé seulement dans cette page&nbsp;: il disparaît au rechargement.</p>
        </div>
        <button type="button" className="btn btn-sm" disabled={entries.length === 0} onClick={clear}>
          Vider
        </button>
      </div>
      {chosen === null ? (
        <section className="card history-empty rise" style={{ '--i': 1 }} aria-label="Séance">
          <p className="history-empty-title">Aucune demande pour l’instant</p>
          <p className="muted">Les demandes de la séance apparaîtront ici.</p>
          <button type="button" className="btn btn-primary" onClick={onNew}>
            Faire une demande
            <ArrowRight />
          </button>
        </section>
      ) : (
        <>
          <Totals entries={entries} active={active} />
          <SessionChart entries={entries} chosenId={chosen.id} onChoose={setChosenId} />
          <div className="history-body">
            <Journal entries={entries} feedbackOf={feedbackOf} chosenId={chosen.id} onChoose={setChosenId} />
            <PointDetail key={chosen.id} entry={chosen} feedback={feedbackOf(chosen)} onReopen={onReopen} />
          </div>
        </>
      )}
    </div>
  )
}

// Les demandes de la séance en trois chiffres, comptés dans les réponses reçues.
function Totals({ entries, active }) {
  const low = entries.filter((entry) => entry.prediction.response.decision === 'approve').length
  const tiles = [
    { label: entries.length === 1 ? 'demande' : 'demandes', value: entries.length },
    { label: 'risque faible', value: low, tone: 'approve' },
    { label: 'risque élevé', value: entries.length - low, tone: 'reject' },
  ]
  return (
    <dl className="totals rise" style={{ '--i': 1 }}>
      {tiles.map((tile) => (
        <div key={tile.label} className="total" data-tone={tile.tone}>
          <dd>
            <Count value={tile.value} active={active} />
          </dd>
          <dt>{tile.label}</dt>
        </div>
      ))}
    </dl>
  )
}

const GRID = [0, 0.25, 0.5, 0.75, 1]

// Le graphique redit ce que le journal donne en texte : il est caché des lecteurs d'écran, et un
// clic sur une colonne choisit le même point qu'un bouton du journal.
function SessionChart({ entries, chosenId, onChoose }) {
  const columns = chartColumns(entries)
  return (
    <section className="card session-chart rise" style={{ '--i': 2 }} aria-hidden="true">
      <div className="session-chart-legend">
        <span className="label">Risque estimé de chaque demande</span>
        <span className="legend-item" data-kind="threshold">
          seuil
        </span>
        <span className="legend-item" data-kind="approved">
          risque faible
        </span>
        <span className="legend-item" data-kind="rejected">
          risque élevé
        </span>
      </div>
      <svg viewBox={`0 0 ${CHART.width} ${CHART.height}`} focusable="false">
        {GRID.map((fraction) => (
          <g key={fraction}>
            <line className="chart-grid" x1={CHART.left} x2={CHART.right} y1={chartY(fraction)} y2={chartY(fraction)} />
            <text className="chart-axis" x={CHART.left - 12} y={chartY(fraction) + 4} textAnchor="end">
              {formatPercent(fraction, 0)}
            </text>
          </g>
        ))}
        {columns.map((column, index) => (
          <g key={column.id} className="chart-column" data-chosen={column.id === chosenId || undefined}>
            <line className="chart-threshold" x1={column.from} x2={column.to} y1={column.thresholdY} y2={column.thresholdY} />
            <line className="chart-stem" x1={column.x} x2={column.x} y1={CHART.bottom} y2={column.pointY} />
            <circle className="chart-point" data-approved={column.approved} cx={column.x} cy={column.pointY} r="9" />
            <text className="chart-axis" x={column.x} y={CHART.bottom + 26} textAnchor="middle">
              {index + 1}
            </text>
            <rect
              className="chart-hit"
              x={column.from}
              y="0"
              width={column.to - column.from}
              height={CHART.height}
              onClick={() => onChoose(column.id)}
            />
          </g>
        ))}
      </svg>
    </section>
  )
}

function Journal({ entries, feedbackOf, chosenId, onChoose }) {
  return (
    <section className="card journal rise" style={{ '--i': 3 }} aria-label="Journal des demandes">
      <ol>
        {entries.map((entry, index) => {
          const point = pointSummary(entry, feedbackOf(entry))
          return (
            <li key={entry.id}>
              <button
                type="button"
                className="journal-row"
                data-marker={point.marker}
                aria-pressed={entry.id === chosenId}
                onClick={() => onChoose(entry.id)}
              >
                <span className="journal-number">{index + 1}</span>
                <span className="journal-time">{formatTime(entry.at)}</span>
                <span className="journal-title">{point.title}</span>
                <span className="journal-line">{point.line}</span>
                {point.feedback && <span className="journal-feedback">{point.feedback}</span>}
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function PointDetail({ entry, feedback, onReopen }) {
  const detail = pointDetail(entry, formatTime(entry.at), feedback)
  const { copied, message, copy } = useCopy()
  const referenceId = useId()

  return (
    <section className="card panel point-detail rise" aria-label="Détail de la demande choisie" data-good={detail.approved}>
      <h2 className="point-detail-title">{detail.title}</h2>
      <p>{detail.text}</p>
      {detail.reference && (
        <p className="point-detail-code">
          <span className="label">Référence</span>
          <code id={referenceId} className="code-box">
            {detail.reference}
          </code>
        </p>
      )}
      <p className="muted">{detail.feedback}</p>
      <div className="panel-actions">
        <button type="button" className="btn btn-sm btn-primary" onClick={() => onReopen(entry.prediction)}>
          Rouvrir le résultat
        </button>
        {detail.reference && (
          <CopyButton
            label="Copier la référence"
            copied={copied === 'reference'}
            onClick={() => copy('reference', detail.reference, referenceId)}
          />
        )}
      </div>
      <CopyStatus message={message} />
    </section>
  )
}
