// Titre principal d'un écran. Quand l'utilisateur change d'écran, le titre prend le focus : un
// lecteur d'écran annonce le nouvel écran et la touche Tab repart du haut. Au chargement de la
// page, le focus reste où le navigateur le met (focus vaut false).
import { useEffect, useRef } from 'react'

export default function ScreenTitle({ children, id, className = 'screen-title', focus = false }) {
  const title = useRef(null)
  useEffect(() => {
    if (focus) title.current?.focus()
    // Seulement à l'arrivée sur l'écran.
  }, [])
  return (
    <h1 ref={title} id={id} tabIndex={-1} className={className}>
      {children}
    </h1>
  )
}
