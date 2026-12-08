// Suivi des demandes envoyées à POST /predict : seule la plus récente peut afficher sa réponse.
// Une modification de la saisie pendant l'envoi périme la demande en cours. Sa réponse, arrivée
// trop tard, est alors ignorée au lieu de s'afficher sous la nouvelle saisie.
export function createRequestTracker() {
  let latest = 0
  return {
    // Nouvelle demande : renvoie son numéro et périme toutes les précédentes.
    start() {
      latest += 1
      return latest
    },
    // La saisie a changé : aucune demande en cours ne lui correspond plus.
    invalidate() {
      latest += 1
    },
    // Vrai si rien n'a changé depuis la demande portant ce numéro.
    isCurrent(request) {
      return request === latest
    },
  }
}
