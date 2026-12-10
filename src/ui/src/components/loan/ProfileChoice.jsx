// Écran 1 de la demande de prêt (A1) : la scène d'ouverture et un dossier à choisir.
// Les dossiers d'exemple viennent de GET /schema ; montant et revenu sont lus dans l'exemple,
// et une ligne dont la valeur manque n'est pas affichée : rien n'est inventé.
import { formatDollars } from '../../format.js'
import { exampleLabel } from '../../schema.js'
import blankSvg from '../../drawings/profil-dossier-vierge.svg?raw'
import moyenSvg from '../../drawings/profil-moyen.svg?raw'
import prudentSvg from '../../drawings/profil-prudent.svg?raw'
import risqueSvg from '../../drawings/profil-risque.svg?raw'
import sceneSvg from '../../drawings/scene-ouverture.svg?raw'
import Drawing from '../Drawing.jsx'
import { NeutralProfileDrawing } from '../Person.jsx'
import { ArrowRight } from '../icons.jsx'
import ScreenTitle from './ScreenTitle.jsx'

const PROFILE_DRAWINGS = { prudent: prudentSvg, moyen: moyenSvg, risque: risqueSvg }

// Lignes montrées sur chaque carte, dans cet ordre.
const CARD_FACTS = [
  { name: 'loan_amnt', label: 'Montant demandé' },
  { name: 'annual_inc', label: 'Revenu annuel' },
]

/**
 * @param {object} props
 * @param {Object<string, object>} props.examples  exemples de GET /schema, par profil
 * @param {number} props.fieldCount                nombre de champs du formulaire
 * @param {(profile: string|null) => void} props.onOpen  null pour le dossier vierge
 * @param {boolean} props.focus  le titre prend le focus (retour depuis un autre écran)
 */
export default function ProfileChoice({ examples, fieldCount, onOpen, focus }) {
  return (
    <div className="choice">
      <section className="choice-hero">
        <div className="choice-intro">
          <ScreenTitle className="display-title" focus={focus}>
            Estimer le risque d’un prêt
          </ScreenTitle>
          <p className="lead">
            Choisissez un dossier d’exemple, ou remplissez le vôtre. Le modèle ne couvre que les prêts de 36&nbsp;mois.
          </p>
        </div>
        <Drawing svg={sceneSvg} className="choice-scene" />
      </section>

      <section className="choice-files" aria-labelledby="titre-dossiers">
        <h2 id="titre-dossiers" className="section-title">
          Dossiers d’exemple
        </h2>
        <div className="profile-grid">
          {Object.entries(examples).map(([profile, example]) => (
            <ProfileCard key={profile} profile={profile} example={example} onOpen={onOpen} />
          ))}
          <article className="profile-card profile-card-blank">
            <Drawing svg={blankSvg} className="profile-art" />
            <h3 className="card-title">Dossier vierge</h3>
            <p className="profile-note">
              Remplir les {fieldCount}&nbsp;{fieldCount === 1 ? 'champ' : 'champs'} soi-même.
            </p>
            <button type="button" className="btn profile-open" onClick={() => onOpen(null)}>
              Commencer
              <ArrowRight />
            </button>
          </article>
        </div>
      </section>
    </div>
  )
}

function ProfileCard({ profile, example, onOpen }) {
  const name = exampleLabel(profile)
  const facts = CARD_FACTS.filter((fact) => isAmount(example?.[fact.name]))
  return (
    <article className="profile-card">
      {Object.hasOwn(PROFILE_DRAWINGS, profile) ? (
        <Drawing svg={PROFILE_DRAWINGS[profile]} className="profile-art" />
      ) : (
        <span className="drawing profile-art">
          <NeutralProfileDrawing label={`Profil ${name} : un personnage neutre`} />
        </span>
      )}
      <h3 className="card-title">{name}</h3>
      {facts.length > 0 && (
        <dl className="profile-facts">
          {facts.map((fact) => (
            <div key={fact.name}>
              <dt>{fact.label}</dt>
              <dd>{formatDollars(example[fact.name])}</dd>
            </div>
          ))}
        </dl>
      )}
      <button type="button" className="btn profile-open" onClick={() => onOpen(profile)}>
        Ouvrir le dossier<span className="visually-hidden"> {name}</span>
        <ArrowRight />
      </button>
    </article>
  )
}

function isAmount(value) {
  return typeof value === 'number' && Number.isFinite(value)
}
