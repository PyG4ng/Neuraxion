// Pied de page : version du contrat de données (GET /schema), origine des données, et rappel
// que l'application est un projet étudiant.
import { Fragment } from 'react'

export default function Footer({ contractVersion }) {
  const parts = [
    contractVersion ? `Contrat de données : version ${contractVersion}` : null,
    'Données publiques de LendingClub, prêts de 36 mois accordés de juin 2007 à décembre 2015',
    'Projet étudiant, pas un service bancaire',
  ].filter(Boolean)
  return (
    <footer className="footer">
      {parts.map((part, position) => (
        <Fragment key={part}>
          {position > 0 && <span aria-hidden="true">·</span>}
          <span>{part}</span>
        </Fragment>
      ))}
    </footer>
  )
}
