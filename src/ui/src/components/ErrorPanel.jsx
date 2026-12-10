// Encadré d'erreur qui remplace un écran (A9, A10, chargement du formulaire) : un dessin, un
// titre, le message de l'API ou de http.js, et les boutons pour repartir.
import Drawing from './Drawing.jsx'
import ScreenTitle from './loan/ScreenTitle.jsx'

// Routes de l'API citées dans un message (« Lancez POST /train »), écrites en police de code.
const ROUTE = /((?:GET|POST) \/[a-z_]+)/

/**
 * @param {object} props
 * @param {string} props.drawing    dessin du kit, en texte SVG
 * @param {string} props.title
 * @param {string} props.message    message de l'API ou de http.js, affiché tel quel
 * @param {'danger'|'warning'} [props.tone]
 * @param {{label: string, message: string}[]} [props.details]  champs refusés hors du formulaire
 * @param {string} [props.advice]
 * @param {import('react').ReactNode} props.children  boutons
 * @param {boolean} [props.focus]
 */
export default function ErrorPanel({
  drawing,
  title,
  message,
  tone = 'danger',
  details = [],
  advice,
  children,
  focus,
}) {
  return (
    <section className="card request-error" aria-label="Résultat de la demande">
      <Drawing svg={drawing} className="request-error-drawing" />
      <div className="request-error-text">
        <ScreenTitle className="request-error-title" focus={focus}>
          {title}
        </ScreenTitle>
        <p className="error-message" data-tone={tone} role="alert">
          <MessageText text={message} />
        </p>
        {details.length > 0 && (
          <ul className="error-details">
            {details.map((detail) => (
              <li key={`${detail.label}-${detail.message}`}>
                <strong>{detail.label}</strong>&nbsp;: {detail.message}
              </li>
            ))}
          </ul>
        )}
        {advice && <p className="muted">{advice}</p>}
        <div className="error-actions">{children}</div>
      </div>
    </section>
  )
}

function MessageText({ text }) {
  return text.split(ROUTE).map((part, index) => (index % 2 === 1 ? <code key={index}>{part}</code> : part))
}
