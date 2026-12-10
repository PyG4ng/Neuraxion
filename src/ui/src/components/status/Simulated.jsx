// Mode simulé (npm run dev:mock, écran D3) : un ruban sous la barre sur tous les écrans, et la
// pastille « réponse simulée » sur chaque résultat.
import { SimulatedIcon } from '../icons.jsx'

export function SimulatedRibbon() {
  return (
    <div role="note" className="simulated-ribbon">
      <SimulatedIcon />
      <span>Mode simulé&nbsp;: l’interface tourne sans API, toutes les réponses sont fictives.</span>
    </div>
  )
}

export function SimulatedPill() {
  return (
    <span className="simulated-pill">
      <SimulatedIcon size={14} />
      réponse simulée
    </span>
  )
}
