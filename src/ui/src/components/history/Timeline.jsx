// Frise de la séance (C2) : bandeaux de la version en service, puis les points dans l'ordre,
// régulièrement espacés (pas à l'échelle du temps). Chaque point garde la même largeur et la frise
// part de la gauche : un seul point reste un point de frise, pas un cadre sur toute la largeur.
// Le dernier bandeau va jusqu'au bord droit. Au-delà de huit points, la frise défile de côté.
import { useEffect, useId, useRef } from 'react'
import { formatTime } from '../../format.js'
import { VISIBLE_POINTS, bandLabel, pointSummary, versionBands } from '../../history.js'
import { TimelineMarker } from '../icons.jsx'

export default function Timeline({ active, entries, feedbackOf, chosenId, onChoose }) {
  const count = entries.length
  const scrolls = count > VISIBLE_POINTS
  const scroller = useRef(null)
  const baseId = useId()
  const bands = versionBands(entries)

  // Les derniers points sont à droite : la frise y défile à chaque nouveau point et à chaque
  // retour sur l'onglet. Cachée, elle n'a pas de largeur et ne peut pas défiler.
  useEffect(() => {
    if (active && scrolls && scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth
  }, [active, count, scrolls])

  return (
    <section className="card timeline" aria-label="Frise de la séance">
      <div className="timeline-scroll" ref={scroller} data-scrolls={scrolls} style={{ '--points': count }}>
        <div className="timeline-bands">
          {bands.map((band, index) => (
            <div
              key={band.from}
              className="timeline-band"
              data-last={index === bands.length - 1}
              style={{ gridColumn: `${band.from + 1} / ${index === bands.length - 1 ? -1 : band.to + 2}` }}
            >
              <span className="timeline-band-text">{bandLabel(band.version)}</span>
            </div>
          ))}
        </div>
        <div className="timeline-track">
          <ol className="timeline-points">
            {entries.map((entry) => {
              const point = pointSummary(entry, feedbackOf(entry))
              const timeId = `${baseId}-${entry.id}`
              return (
                <li key={entry.id} className="timeline-point">
                  <span className="timeline-time" id={timeId}>
                    {formatTime(entry.at)}
                  </span>
                  <button
                    type="button"
                    className="timeline-button"
                    aria-pressed={entry.id === chosenId}
                    aria-describedby={timeId}
                    onClick={() => onChoose(entry.id)}
                  >
                    <TimelineMarker kind={point.marker} />
                    <span className="timeline-text">
                      <b>{point.title}</b>
                      <span>{point.line}</span>
                      {point.feedback && <i>{point.feedback}</i>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
      </div>
    </section>
  )
}
