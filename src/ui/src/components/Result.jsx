import { SIMULATED } from '../api.js'
import { formatPercent } from '../validation.js'

// Réponse de POST /predict, en version simple : la tâche U2 (#23) complétera l'affichage
// du résultat et rendra chaque erreur de l'API compréhensible.
export default function Result({ outcome }) {
  if (outcome.error) {
    return (
      <section className="card result result-failed" role="alert">
        <h2>La demande n'a pas abouti</h2>
        <p>{outcome.error.message}</p>
      </section>
    )
  }

  const response = outcome.response
  const approved = response.decision === 'approve'
  return (
    <section className={approved ? 'card result result-approve' : 'card result result-reject'} role="status">
      <h2>{approved ? 'Prêt accordé' : 'Prêt refusé'}</h2>
      <p>
        Probabilité de défaut : <strong>{formatPercent(response.default_probability)}</strong>, pour un seuil de
        décision de {formatPercent(response.decision_threshold)}.
      </p>
      <p className="muted">
        Modèle {response.model_name}, version {response.model_version}
        {SIMULATED && ' (réponse simulée)'}.
      </p>
    </section>
  )
}
