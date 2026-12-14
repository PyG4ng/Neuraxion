// Gerbe de confettis quand un verdict favorable tombe (risque de défaut faible, modèle promu). Un canvas
// posé par-dessus la page le temps de la chute, puis retiré. Décor seulement : il ne gêne ni la
// souris ni les lecteurs d'écran.

const COLORS = ['#12c27e', '#c8f169', '#0e1512', '#ffffff', '#08804f']
const COUNT = 110
const GRAVITY = 1500
const LIFE_SECONDS = 2.4

/** Pièces de la gerbe au départ : position, vitesse, taille, couleur, rotation. */
export function burstPieces(x, y, count = COUNT, random = Math.random) {
  return Array.from({ length: count }, (_, index) => {
    // Un éventail vers le haut, plus large que haut.
    const angle = -Math.PI / 2 + (random() - 0.5) * Math.PI * 1.25
    const speed = 420 + random() * 780
    return {
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 7 + random() * 9,
      round: index % 3 === 0,
      color: COLORS[index % COLORS.length],
      spin: (random() - 0.5) * 14,
      angle: random() * Math.PI,
    }
  })
}

/**
 * Lance une gerbe depuis un point de la page (coordonnées du viewport).
 * @param {number} clientX
 * @param {number} clientY
 */
export function burst(clientX, clientY) {
  const canvas = document.createElement('canvas')
  canvas.className = 'burst'
  canvas.setAttribute('aria-hidden', 'true')
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = window.innerWidth * ratio
  canvas.height = window.innerHeight * ratio
  document.body.append(canvas)
  const context = canvas.getContext('2d')
  if (!context) {
    canvas.remove()
    return
  }
  context.scale(ratio, ratio)

  const pieces = burstPieces(clientX, clientY)
  let last = null
  let age = 0

  function frame(now) {
    const elapsed = last === null ? 0 : Math.min((now - last) / 1000, 0.05)
    last = now
    age += elapsed
    context.clearRect(0, 0, window.innerWidth, window.innerHeight)
    // Les pièces s'effacent sur le dernier tiers de leur chute.
    context.globalAlpha = Math.min(1, (LIFE_SECONDS - age) / (LIFE_SECONDS / 3))
    for (const piece of pieces) {
      piece.vy += GRAVITY * elapsed
      piece.vx *= 1 - 1.2 * elapsed
      piece.x += piece.vx * elapsed
      piece.y += piece.vy * elapsed
      piece.angle += piece.spin * elapsed
      context.save()
      context.translate(piece.x, piece.y)
      context.rotate(piece.angle)
      context.fillStyle = piece.color
      if (piece.round) {
        context.beginPath()
        context.arc(0, 0, piece.size / 2, 0, Math.PI * 2)
        context.fill()
      } else {
        context.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2)
      }
      context.restore()
    }
    if (age < LIFE_SECONDS) requestAnimationFrame(frame)
    else canvas.remove()
  }
  requestAnimationFrame(frame)
}
