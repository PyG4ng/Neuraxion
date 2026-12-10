// Message d'une erreur, tel que l'interface l'affiche dans un encadré : celui de l'API (champ
// detail) ou celui de http.js (API injoignable, réponse inattendue), jamais reformulé.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.

const FALLBACK = 'Erreur inattendue dans l’interface. Rechargez la page, puis réessayez.'

/** @param {Error} error  ApiError de http.js, ou toute autre erreur */
export function errorMessage(error) {
  if (typeof error?.detail === 'string' && error.detail.trim() !== '') return error.detail
  return FALLBACK
}
