// Écran 1 de la demande de prêt : l'accueil du produit, les trois temps d'une demande
// (« Comment ça marche »), puis un dossier à choisir.
// Les dossiers d'exemple viennent de GET /schema ; les deux lignes de chaque carte sont les deux
// premiers nombres obligatoires du contrat, lus dans l'exemple. Les trois pastilles autour de la
// jauge viennent de GET /health et du contrat, comme les nombres des étapes. Rien n'est inventé.
import { formatFieldValue, formatPercent, plural } from '../../format.js'
import { openingSteps } from '../../opening.js'
import { exampleLabel, layoutFields } from '../../schema.js'
import { ScreenTitle } from '../common.jsx'
import { ArrowRight } from '../icons.jsx'
import { SplitText, followsPointer, magnetic } from '../motion.jsx'

// La carte penche vers le pointeur, et un reflet le suit (voir .file-card dans loan.css).
const tilt = {
  onPointerMove(event) {
    if (!followsPointer(event)) return
    const card = event.currentTarget
    const box = card.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width
    const y = (event.clientY - box.top) / box.height
    card.style.setProperty('--rx', `${(0.5 - y) * 10}deg`)
    card.style.setProperty('--ry', `${(x - 0.5) * 12}deg`)
    card.style.setProperty('--mx', `${x * 100}%`)
    card.style.setProperty('--my', `${y * 100}%`)
  },
  onPointerLeave(event) {
    const card = event.currentTarget
    card.style.setProperty('--rx', '0deg')
    card.style.setProperty('--ry', '0deg')
  },
}

// La jauge de l'accueil suit le pointeur sur toute la largeur du bandeau.
const parallax = {
  onPointerMove(event) {
    if (!followsPointer(event)) return
    const hero = event.currentTarget
    const box = hero.getBoundingClientRect()
    hero.style.setProperty('--px', ((event.clientX - box.left) / box.width - 0.5).toFixed(3))
    hero.style.setProperty('--py', ((event.clientY - box.top) / box.height - 0.5).toFixed(3))
  },
  onPointerLeave(event) {
    event.currentTarget.style.setProperty('--px', '0')
    event.currentTarget.style.setProperty('--py', '0')
  },
}

/**
 * @param {object} props
 * @param {Object<string, object>} props.examples  exemples de GET /schema, par profil
 * @param {import('../../schema.js').Field[]} props.fields
 * @param {import('../../health.js').Health} props.health
 * @param {(profile: string|null) => void} props.onOpen  null pour le dossier vierge
 * @param {boolean} props.focus  le titre prend le focus (retour depuis un autre écran)
 */
export default function Opening({ examples, fields, health, onOpen, focus }) {
  const facts = layoutFields(fields).numbers.slice(0, 2)
  const profiles = Object.entries(examples)
  const steps = openingSteps(fields, health.model)
  // Les blocs arrivent l'un après l'autre, de haut en bas (--i, voir .rise dans base.css).
  const filesStart = 7 + steps.length
  return (
    <div className="screen opening">
      <section className="hero" {...parallax}>
        <div className="hero-text">
          <p className="chip rise">Risque de crédit · prêts de 36&nbsp;mois</p>
          <ScreenTitle className="hero-title" focus={focus}>
            <span className="hero-line">
              <SplitText text="Le risque d’un prêt," />
            </span>
            <span className="hero-line">
              <em>
                <SplitText text="lu en un instant." start={16} />
              </em>
            </span>
          </ScreenTitle>
          <p className="lead rise" style={{ '--i': 4 }}>
            Ouvrez un dossier&nbsp;: Neuraxion estime le risque que le prêt ne soit pas remboursé, le compare au
            seuil, et vous dit si le risque de défaut est faible ou élevé.
          </p>
          <div className="hero-actions rise" style={{ '--i': 5 }}>
            <button type="button" className="btn btn-primary btn-lg magnetic" onClick={() => onOpen(null)} {...magnetic}>
              Nouveau dossier
              <ArrowRight />
            </button>
            <a href="#dossiers" className="hero-more">
              ou partir d’un exemple
            </a>
          </div>
        </div>
        <HeroGauge health={health} fieldCount={fields.length} />
      </section>

      <Steps steps={steps} start={6} />

      <section id="dossiers" className="opening-files" aria-labelledby="titre-dossiers">
        <h2 id="titre-dossiers" className="section-title rise" style={{ '--i': filesStart }}>
          Dossiers d’exemple
        </h2>
        <div className="file-cards">
          {profiles.map(([profile, example], index) => (
            <button
              key={profile}
              type="button"
              className="file-card rise"
              style={{ '--i': filesStart + 1 + index }}
              onClick={() => onOpen(profile)}
              {...tilt}
            >
              <span className="file-card-number">{String(index + 1).padStart(2, '0')}</span>
              <span className="file-card-name">{exampleLabel(profile)}</span>
              <span className="file-card-facts">
                {facts
                  .filter((field) => typeof example?.[field.name] === 'number')
                  .map((field) => (
                    <span key={field.name} className="file-card-fact">
                      <span>{field.label}</span>
                      <b>{formatFieldValue(field, example[field.name])}</b>
                    </span>
                  ))}
              </span>
              <span className="file-card-open">
                Ouvrir le dossier
                <ArrowRight />
              </span>
            </button>
          ))}
          <button
            type="button"
            className="file-card file-card-blank rise"
            style={{ '--i': filesStart + 1 + profiles.length }}
            onClick={() => onOpen(null)}
            {...tilt}
          >
            <span className="file-card-number">+</span>
            <span className="file-card-name">Dossier vierge</span>
            <span className="file-card-facts">
              <span className="file-card-fact">
                <span>{plural(fields.length, 'champ')} à remplir soi-même.</span>
              </span>
            </span>
            <span className="file-card-open">
              Commencer
              <ArrowRight />
            </span>
          </button>
        </div>
      </section>
    </div>
  )
}

// Les trois temps d'une demande, avant les dossiers d'exemple. La liste numérotée porte l'ordre :
// le chiffre affiché n'est pas relu par les lecteurs d'écran.
function Steps({ steps, start }) {
  return (
    <section className="opening-steps" aria-labelledby="titre-etapes">
      <h2 id="titre-etapes" className="section-title rise" style={{ '--i': start }}>
        Comment ça marche
      </h2>
      <ol className="steps">
        {steps.map((step, index) => (
          <li key={step.title} className="step rise" style={{ '--i': start + 1 + index }}>
            <span className="step-number" aria-hidden="true">
              {index + 1}
            </span>
            <h3 className="step-title">{step.title}</h3>
            <p className="step-text">{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

// Décor de l'accueil : une jauge en trois anneaux qui tournent, avec autour ce que l'on sait du
// modèle en service (GET /health). Les anneaux ne montrent aucune mesure.
function HeroGauge({ health, fieldCount }) {
  const { model } = health
  return (
    <div className="hero-visual rise" style={{ '--i': 2 }}>
      <div className="orb" aria-hidden="true">
        <svg className="orb-layer orb-far" viewBox="0 0 400 400" focusable="false">
          <circle className="orb-track" cx="200" cy="200" r="176" />
          <circle className="orb-arc orb-arc-outer" cx="200" cy="200" r="176" pathLength="100" />
        </svg>
        <svg className="orb-layer orb-mid" viewBox="0 0 400 400" focusable="false">
          <circle className="orb-track" cx="200" cy="200" r="128" />
          <circle className="orb-arc orb-arc-mid" cx="200" cy="200" r="128" pathLength="100" />
          <g className="orb-bead">
            <circle cx="200" cy="72" r="13" />
          </g>
        </svg>
        <svg className="orb-layer orb-near" viewBox="0 0 400 400" focusable="false">
          <circle className="orb-core" cx="200" cy="200" r="74" />
          <path className="orb-n" d="M176 232 V170 L224 232 V182" />
          <circle className="orb-dot" cx="224" cy="170" r="10" />
        </svg>
      </div>
      <dl className="hero-chips">
        <div className="hero-chip" data-place="top">
          <dt>Service</dt>
          <dd>{health.state === 'ok' ? 'Prêt à répondre' : health.state === 'checking' ? 'Vérification…' : 'Indisponible'}</dd>
        </div>
        {model && (
          <div className="hero-chip" data-place="right">
            <dt>Seuil de risque</dt>
            <dd>{formatPercent(model.decision_threshold)}</dd>
          </div>
        )}
        <div className="hero-chip" data-place="bottom">
          <dt>Un dossier</dt>
          <dd>{plural(fieldCount, 'information')}</dd>
        </div>
      </dl>
    </div>
  )
}
