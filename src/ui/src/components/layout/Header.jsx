// Barre du haut, sur tous les écrans : logo, onglets, puis le voyant d'état à droite.
// Les onglets sont de vrais liens (#demande, #entrainement, #historique) : le bouton Précédent
// du navigateur revient à l'onglet d'avant.
import { Logo } from '../icons.jsx'

/**
 * @param {object} props
 * @param {{id: string, label: string}[]} props.tabs
 * @param {string} props.current        onglet affiché
 * @param {() => void} props.onHome     retour à l'écran 1 de la demande de prêt
 * @param {import('react').ReactNode} [props.status]  voyant d'état
 */
export default function Header({ tabs, current, onHome, status }) {
  return (
    <header className="topbar">
      <a
        href="#demande"
        className="brand"
        aria-label="Neuraxion, accueil"
        onClick={() => {
          onHome()
        }}
      >
        <Logo />
        <span className="brand-name" aria-hidden="true">
          NEURAXION
        </span>
      </a>
      <nav className="tabs" aria-label="Parties de l’interface">
        {tabs.map((tab) => (
          <a
            key={tab.id}
            href={`#${tab.id}`}
            className="tab"
            aria-current={tab.id === current ? 'page' : undefined}
          >
            {tab.label}
          </a>
        ))}
      </nav>
      {status}
    </header>
  )
}
