// Écran 3 quand l'API n'a pas renvoyé de décision : aucune décision n'est affichée, le dossier
// est gardé. Aucun modèle validé (503 MODEL_UNAVAILABLE) propose d'aller à l'Espace technique ;
// les autres erreurs (API injoignable, base indisponible, erreur interne...) partagent le même
// écran, chacune avec son message.
import { errorMessage } from '../../messages.js'
import { ErrorPanel } from '../common.jsx'
import { ArrowLeft } from '../icons.jsx'

/**
 * @param {object} props
 * @param {Error} props.error
 * @param {{label: string, message: string}[]} props.details  champs refusés (422), dont un au moins hors du formulaire
 * @param {string} props.advice  conseil d'un 422 (explain.js) : recharger la page si un champ est inconnu
 * @param {string} props.fileName   « Dossier Moyen », « Nouveau dossier »
 * @param {string} props.sentTime   heure d'envoi, déjà écrite
 * @param {boolean} props.sending   un nouvel envoi est en cours
 * @param {() => void} props.onRetry
 * @param {() => void} props.onEdit
 * @param {() => void} props.onNew
 * @param {() => void} props.onOpenModel
 * @param {boolean} props.focus
 */
export default function RequestError({
  error,
  details,
  advice,
  fileName,
  sentTime,
  sending,
  onRetry,
  onEdit,
  onNew,
  onOpenModel,
  focus,
}) {
  const noModel = error?.code === 'MODEL_UNAVAILABLE'
  const retry = (
    <button
      type="button"
      className={noModel ? 'btn' : 'btn btn-primary'}
      onClick={onRetry}
      disabled={sending}
      aria-busy={sending || undefined}
    >
      {sending ? 'Envoi en cours…' : 'Réessayer'}
    </button>
  )
  return (
    <div className="screen decision-screen">
      <div className="decision-topline rise">
        <button type="button" className="back-link" onClick={onEdit}>
          <ArrowLeft size={16} />
          Modifier le dossier
        </button>
        <span className="decision-sent">
          {fileName}, demande envoyée à {sentTime}
        </span>
        <button type="button" className="btn btn-sm" onClick={onNew}>
          Nouvelle demande
        </button>
      </div>
      {noModel ? (
        <ErrorPanel title="Aucun modèle n’est en service" message={errorMessage(error)} tone="warning" focus={focus}>
          <button type="button" className="btn btn-primary" onClick={onOpenModel}>
            Ouvrir l’Espace technique
          </button>
          {retry}
        </ErrorPanel>
      ) : (
        <ErrorPanel
          title="La demande n’a pas pu aboutir"
          message={errorMessage(error)}
          details={details}
          advice={advice}
          focus={focus}
        >
          {retry}
          <button type="button" className="btn" onClick={onEdit}>
            Modifier le dossier
          </button>
        </ErrorPanel>
      )}
    </div>
  )
}
