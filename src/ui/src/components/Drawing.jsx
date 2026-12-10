// Dessin du kit de design (src/ui/src/drawings), inséré tel quel dans la page. Les fichiers sont
// importés avec le suffixe ?raw de Vite, qui en donne le texte.
//
// En ligne plutôt que dans une balise <img> : le texte des dessins prend la police de la page, et
// leurs animations s'arrêtent avec prefers-reduced-motion comme le reste de l'interface.
// Le texte inséré vient d'un fichier du dépôt, jamais de l'API ni de la saisie.
export default function Drawing({ svg, className = '', decorative = false }) {
  return (
    <span
      className={`drawing ${className}`.trim()}
      aria-hidden={decorative || undefined}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
