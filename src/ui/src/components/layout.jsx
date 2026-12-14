// Ce qui entoure les écrans : la barre du haut (marque, parties de l'agent, voyant d'état, visite
// guidée, Espace technique), les bandeaux d'état, et le pied de page.
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { formatTime } from '../format.js'
import { BANNER_TEXTS, HEALTH_LABELS, statusRows } from '../health.js'
import { Chevron, LockIcon, PlayIcon, RefreshIcon, StatusIcon, WarningIcon } from './icons.jsx'

/**
 * Le logo : un N dont le dernier trait finit sur un point, la décision. Décoratif : le nom est
 * écrit à côté.
 */
export function Logo({ size = 34 }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 34 34" aria-hidden="true" focusable="false">
      <rect className="logo-tile" width="34" height="34" rx="10.5" />
      <path className="logo-n" d="M10.5 24 V10.5 L22.5 24 V13" pathLength="1" />
      <circle className="logo-dot" cx="22.5" cy="10" r="2.6" />
    </svg>
  )
}

/**
 * Barre du haut, sur tous les écrans. Les parties de l'agent sont de vrais liens (#demande,
 * #suivi) : le bouton Précédent du navigateur revient à la partie d'avant. Une pastille glisse
 * sous la partie affichée ; elle disparaît sur les pages à part (Espace technique, visite).
 * @param {object} props
 * @param {{id: string, label: string}[]} props.tabs
 * @param {string} props.current        partie affichée
 * @param {(id: string) => void} props.onOpen
 * @param {() => void} props.onHome  clic sur le logo : première partie, revenue à son premier écran
 * @param {import('react').ReactNode} props.children  outils à droite
 */
export function Header({ tabs, current, onOpen, onHome, children }) {
  const nav = useRef(null)
  const [pill, setPill] = useState(null)

  useLayoutEffect(() => {
    const place = () => {
      const active = nav.current?.querySelector('[aria-current="page"]')
      setPill(active ? { left: active.offsetLeft, width: active.offsetWidth } : null)
    }
    place()
    // Les polices arrivent après le premier affichage et changent la largeur des liens.
    const observer = new ResizeObserver(place)
    observer.observe(nav.current)
    return () => observer.disconnect()
  }, [current])

  const open = (id) => (event) => {
    // Clic simple : la partie change avec sa transition. Ctrl + clic garde le comportement du lien.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    onOpen(id)
  }

  const home = (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    onHome()
  }

  return (
    <header className="topbar">
      <a href={`#${tabs[0].id}`} className="brand" aria-label="Neuraxion, accueil" onClick={home}>
        <Logo />
        <span aria-hidden="true">Neuraxion</span>
      </a>
      <nav ref={nav} className="tabs" aria-label="Parties de l’interface">
        <span
          className="tab-pill"
          aria-hidden="true"
          style={pill ? { transform: `translateX(${pill.left}px)`, width: pill.width } : { opacity: 0 }}
        />
        {tabs.map((tab) => (
          <a
            key={tab.id}
            href={`#${tab.id}`}
            className="tab"
            aria-current={tab.id === current ? 'page' : undefined}
            onClick={open(tab.id)}
          >
            {tab.label}
          </a>
        ))}
      </nav>
      <div className="topbar-tools">{children}</div>
    </header>
  )
}

/**
 * Voyant d'état de la barre : un mot et une forme par état, et le détail au clic.
 * @param {object} props
 * @param {import('../health.js').Health} props.health
 * @param {Date|null} props.checkedAt
 * @param {boolean} props.checking
 * @param {() => void} props.onRefresh
 */
export function StatusLight({ health, checkedAt, checking, onRefresh }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const button = useRef(null)
  const popoverId = useId()
  const titleId = useId()

  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    const onPointer = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  const { rows, threshold } = statusRows(health)
  return (
    <div className="status" ref={root}>
      <button
        ref={button}
        type="button"
        className="status-light"
        data-state={health.state}
        // Le mot de l'état disparaît sur un écran étroit : le nom du bouton le garde.
        aria-label={`État du système\u00a0: ${HEALTH_LABELS[health.state]}`}
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="status-dot">
          <StatusIcon state={health.state} size={12} />
        </span>
        <span>{HEALTH_LABELS[health.state]}</span>
        <Chevron open={open} size={14} />
      </button>
      <section id={popoverId} className="card status-popover" aria-labelledby={titleId} hidden={!open}>
        <h2 id={titleId} className="label">
          État du système
        </h2>
        <ul className="status-rows">
          {rows.map((row) => (
            <li key={row.text} data-state={row.state}>
              <StatusIcon state={row.state} />
              <span>{row.text}</span>
            </li>
          ))}
          {threshold && <li className="status-threshold">Seuil de décision&nbsp;: {threshold}</li>}
        </ul>
        <div className="status-foot">
          <span className="field-hint" aria-live="polite">
            {checkedAt ? `Vérifié à ${formatTime(checkedAt)}` : 'Vérification en cours…'}
          </span>
          <button type="button" className="btn btn-sm" onClick={onRefresh} disabled={checking}>
            <RefreshIcon size={14} />
            Actualiser
          </button>
        </div>
      </section>
    </div>
  )
}

/** Lien vers la visite guidée, à part des parties du produit. */
export function TourLink({ current, onOpen }) {
  return (
    <a
      href="#visite"
      className="tour-link"
      aria-current={current ? 'page' : undefined}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return
        event.preventDefault()
        onOpen()
      }}
    >
      <PlayIcon size={14} />
      Visite guidée
    </a>
  )
}

/**
 * Lien vers l'Espace technique (modèle en service, entraînements), à droite, à part des parties
 * de l'agent. Son cadenas annonce la clé que la page demande pour lancer un entraînement ; la page
 * elle-même s'ouvre sans clé.
 */
export function TechnicalLink({ current, onOpen }) {
  return (
    <a
      href="#modele"
      className="technical-link"
      aria-current={current ? 'page' : undefined}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return
        event.preventDefault()
        onOpen()
      }}
    >
      <LockIcon size={15} />
      Espace technique
    </a>
  )
}

/**
 * Bandeau sous la barre quand quelque chose manque (modèle, base, API). Tout va bien et la
 * vérification en cours n'en ont pas.
 */
export function StatusBanner({ health, checking, onRefresh, onOpenModel }) {
  const text = BANNER_TEXTS[health.state]
  return (
    <div role="status" className="banner-slot">
      {text && (
        <div className="banner" data-state={health.state}>
          <WarningIcon />
          <span>{text}</span>
          {health.state === 'no-model' ? (
            <button type="button" className="btn btn-sm" onClick={onOpenModel}>
              Ouvrir l’Espace technique
            </button>
          ) : (
            <button type="button" className="btn btn-sm" onClick={onRefresh} disabled={checking}>
              Actualiser
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Mode simulé : dit sur tous les écrans que rien ne vient d'un modèle. */
export function SimulatedRibbon() {
  return (
    <div role="note" className="banner" data-state="simulated">
      <WarningIcon />
      <span>Mode simulé&nbsp;: l’interface tourne sans API, toutes les réponses sont fictives.</span>
    </div>
  )
}

/**
 * Pied de page : version du contrat de données (GET /schema), origine des données, et rappel
 * que l'application est un projet étudiant.
 */
export function Footer({ contractVersion }) {
  const parts = [
    contractVersion ? `Contrat de données\u00a0: version ${contractVersion}` : null,
    'Données publiques de LendingClub, prêts de 36 mois accordés de juin 2007 à décembre 2015',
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
