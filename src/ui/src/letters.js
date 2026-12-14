// Découpage d'un mot pour les titres qui arrivent lettre par lettre (components/motion.jsx).

// Une ponctuation reste collée à la lettre qui la précède : « prêt, » ne s'écarte pas.
const PUNCTUATION = /[,.;:!?’']/

/**
 * Les morceaux d'un mot qui bougent ensemble : une lettre, avec la ponctuation qui la suit.
 * @param {string} word
 * @returns {string[]}
 */
export function letterUnits(word) {
  const units = []
  for (const letter of word) {
    if (units.length > 0 && PUNCTUATION.test(letter)) units[units.length - 1] += letter
    else units.push(letter)
  }
  return units
}
