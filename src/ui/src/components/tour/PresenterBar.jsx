// Barre de présentation : pendant la visite guidée, elle suit la personne qui présente sur les
// écrans du produit. Elle rappelle l'étape à venir et ce qu'il y a à en dire, et la joue d'un
// clic ou de la touche Page suivante. À la fin, elle propose de relancer la démonstration.
import { plural } from '../../format.js'
import { ArrowLeft, ArrowRight, CheckIcon, CrossIcon, RefreshIcon } from '../icons.jsx'

/**
 * @param {object} props
 * @param {import('../../demo.js').DemoStep[]} props.steps
 * @param {Object<string, {done: boolean, result: string|null}>} props.progress
 * @param {import('../../demo.js').DemoStep|null} props.next  étape à jouer, null à la fin (demo.js, nextStep)
 * @param {string|null} props.running  étape en train de se jouer
 * @param {(step: import('../../demo.js').DemoStep) => void} props.onActivate
 * @param {() => void} props.onRestart   relance la démonstration terminée
 * @param {(() => void)|null} props.onOpenTour  retour à la page de la visite ; null sur cette page,
 *   où le bouton Visite n'a pas lieu d'être
 * @param {() => void} props.onClose     quitte la visite : la barre disparaît
 */
export default function PresenterBar({ steps, progress, next, running, onActivate, onRestart, onOpenTour, onClose }) {
  const shown = steps.find((step) => step.id === running) ?? next
  const position = shown ? steps.indexOf(shown) + 1 : steps.length
  const done = steps.filter((step) => progress[step.id]?.done).length
  return (
    <aside className="presenter" aria-label="Visite guidée en cours">
      {onOpenTour && (
        <button type="button" className="presenter-tool" onClick={onOpenTour}>
          <ArrowLeft size={16} />
          Visite
        </button>
      )}
      <ol className="presenter-dots" aria-hidden="true">
        {steps.map((step) => (
          <li key={step.id} data-done={progress[step.id]?.done || undefined} data-current={step === shown || undefined} />
        ))}
      </ol>
      <div className="presenter-step" role="status">
        {shown ? (
          <>
            <span className="presenter-count">
              Étape {position} sur {steps.length}
            </span>
            <b>{shown.title}</b>
            <span className="presenter-say">{shown.say}</span>
          </>
        ) : (
          <>
            <span className="presenter-count">
              <CheckIcon size={14} /> Démonstration terminée
            </span>
            <b>
              {done === steps.length
                ? 'Toutes les étapes sont faites'
                : `${plural(done, 'étape faite', 'étapes faites')} sur ${steps.length}`}
            </b>
          </>
        )}
      </div>
      {next ? (
        <button
          type="button"
          className="btn btn-lime"
          disabled={running !== null}
          aria-busy={running !== null || undefined}
          onClick={() => onActivate(next)}
        >
          {running !== null ? 'En cours…' : next.action}
          {running === null && <ArrowRight />}
        </button>
      ) : (
        <button type="button" className="btn btn-lime" disabled={running !== null} onClick={onRestart}>
          <RefreshIcon size={16} />
          Relancer
        </button>
      )}
      <button type="button" className="presenter-tool presenter-close" onClick={onClose} aria-label="Quitter la visite guidée">
        <CrossIcon size={16} />
      </button>
    </aside>
  )
}
