// Partie Suivi : la séance en chiffres, en un graphique (chaque probabilité face au seuil en
// service), le journal des points, et le détail du point choisi. Gardé seulement dans la page.
import { useId, useState } from 'react'
import { formatPercent, formatTime } from '../../format.js'
import { bandLabel, pointDetail, pointSummary, versionBands } from '../../history.js'
import { CHART, chartColumns, chartY } from '../../sessionChart.js'
import { CodeCopy, ScreenTitle } from '../common.jsx'
import { ArrowRight, CheckCircleIcon, CrossIcon, WarningIcon } from '../icons.jsx'
import { Count, SplitText } from '../motion.jsx'

/**
 * @param {object} props
 * @param {object[]} props.entries  points de la séance, dans l'ordre d'arrivée
 * @param {Record<string, {feedback: 'agree'|'disagree', comment: string|null}>} props.feedbacks  avis et commentaire,
 *   par identifiant d'inférence
 * @param {() => void} props.onClear
 * @param {(prediction: object) => void} props.onReopen  réaffiche un résultat dans la partie Demande de prêt
 * @param {() => void} props.onNew  ouvre la partie Demande de prêt
 * @param {boolean} props.active  la partie Suivi est affichée : ses totaux défilent à l'arrivée
 */
export default function HistoryTab({ entries, feedbacks, onClear, onReopen, onNew, active }) {
  const [chosenId, setChosenId] = useState(null)
  const titleId = useId()
  // Sans choix, le dernier point est montré.
  const chosen = entries.find((entry) => entry.id === chosenId) ?? entries.at(-1) ?? null
  const feedbackOf = (entry) =>
    entry.kind === 'prediction' ? feedbacks[entry.prediction.response.inference_id] : undefined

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
          <p className="muted">Les demandes et les entraînements de la séance apparaîtront ici.</p>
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
            <PointDetail
              key={chosen.id}
              entry={chosen}
              number={entries.indexOf(chosen) + 1}
              feedback={feedbackOf(chosen)}
              onReopen={onReopen}
            />
          </div>
        </>
      )}
    </div>
  )
}

// La séance en quatre chiffres, comptés dans les réponses reçues.
function Totals({ entries, active }) {
  const predictions = entries.filter((entry) => entry.kind === 'prediction')
  const approved = predictions.filter((entry) => entry.prediction.response.decision === 'approve').length
  const tiles = [
    { label: predictions.length === 1 ? 'demande' : 'demandes', value: predictions.length },
    { label: 'risque faible', value: approved, tone: 'approve' },
    { label: 'risque élevé', value: predictions.length - approved, tone: 'reject' },
    {
      label: entries.length - predictions.length === 1 ? 'entraînement' : 'entraînements',
      value: entries.length - predictions.length,
    },
  ]
  return (
    <dl className="totals rise" style={{ '--i': 1 }}>
      {tiles.map((tile) => (
        <div key={tile.label} className="total" data-tone={tile.tone}>
          <dt>{tile.label}</dt>
          <dd>
            <Count value={tile.value} active={active} />
          </dd>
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
          seuil de décision
        </span>
        <span className="legend-item" data-kind="approved">
          risque faible
        </span>
        <span className="legend-item" data-kind="rejected">
          risque élevé
        </span>
        <span className="legend-item" data-kind="training">
          entraînement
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
            {column.thresholdY !== null && (
              <line className="chart-threshold" x1={column.from} x2={column.to} y1={column.thresholdY} y2={column.thresholdY} />
            )}
            {column.kind === 'training' ? (
              <>
                <line className="chart-training" x1={column.x} x2={column.x} y1={CHART.top} y2={CHART.bottom} />
                <rect
                  className="chart-training-mark"
                  data-promoted={column.promoted}
                  x={column.x - 7}
                  y={CHART.top - 7}
                  width="14"
                  height="14"
                  rx="3"
                  transform={`rotate(45 ${column.x} ${CHART.top})`}
                />
              </>
            ) : (
              <>
                <line className="chart-stem" x1={column.x} x2={column.x} y1={CHART.bottom} y2={column.pointY} />
                <circle className="chart-point" data-approved={column.approved} cx={column.x} cy={column.pointY} r="9" />
              </>
            )}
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
        {/* Repères de version dessinés après les colonnes : un point très haut dans la colonne
            suivante ne les cache pas. Leur rangée vient de chartColumns. */}
        {columns
          .filter((column) => column.served)
          .map((column) => (
            <text
              key={`version-${column.id}`}
              className="chart-version"
              x={column.served.x}
              y={column.served.y}
              textAnchor={column.served.anchor}
            >
              {column.served.text}
            </text>
          ))}
      </svg>
    </section>
  )
}

function Journal({ entries, feedbackOf, chosenId, onChoose }) {
  const bands = versionBands(entries)
  return (
    <section className="card journal rise" style={{ '--i': 3 }} aria-label="Journal de la séance">
      {bands.map((band) => (
        <div key={band.from} className="journal-band">
          <h2 className="label">{bandLabel(band.version)}</h2>
          <ol>
            {entries.slice(band.from, band.to + 1).map((entry, offset) => {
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
                    <span className="journal-number">{band.from + offset + 1}</span>
                    <span className="journal-time">{formatTime(entry.at)}</span>
                    <span className="journal-title">{point.title}</span>
                    <span className="journal-line">{point.line}</span>
                    {point.feedback && <span className="journal-feedback">{point.feedback}</span>}
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
      ))}
    </section>
  )
}

// Fiche du point choisi, en lignes : le numéro et l'heure, le dossier ou le préréglage, une
// pastille pour le niveau de risque ou le verdict, puis une ligne par valeur. Le numéro est celui
// du journal et du graphique.
function PointDetail({ entry, number, feedback, onReopen }) {
  const detail = pointDetail(entry, feedback)
  const isPrediction = entry.kind === 'prediction'
  let Icon = CheckCircleIcon
  if (!detail.good) Icon = isPrediction ? WarningIcon : CrossIcon
  return (
    <section className="card panel point-detail rise" aria-label="Détail du point choisi">
      <div className="point-detail-head">
        <span className="label">
          {isPrediction ? 'Demande' : 'Entraînement'} n°&nbsp;{number}
        </span>
        <span className="point-detail-time">{formatTime(entry.at)}</span>
      </div>
      <h2 className="point-detail-title">{detail.title}</h2>
      <p className="level-badge" data-good={detail.good}>
        <Icon size={16} />
        {detail.level}
      </p>
      <dl className="point-detail-facts">
        {detail.facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>
              {fact.value}
              {fact.note && <span className="point-detail-note">{fact.note}</span>}
            </dd>
          </div>
        ))}
        <div>
          <dt>{detail.code.label}</dt>
          <dd>
            <CodeCopy text={detail.code.value} missing={detail.code.missing} />
          </dd>
        </div>
      </dl>
      {isPrediction && (
        <div className="panel-actions">
          <button type="button" className="btn btn-sm btn-primary" onClick={() => onReopen(entry.prediction)}>
            Rouvrir le résultat
          </button>
        </div>
      )}
    </section>
  )
}
