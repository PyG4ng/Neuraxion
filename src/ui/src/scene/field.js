// Fond animé : de grandes nappes de couleur claire qui se mêlent lentement, comme de l'encre dans
// l'eau. Les nappes suivent le pointeur, prennent la couleur d'un verdict et laissent passer une
// onde quand une décision tombe. C'est un décor : il ne représente aucune donnée.
//
// Dessiné par un seul shader WebGL 2, sans bibliothèque. Sans WebGL 2, createField renvoie null
// et la page garde son fond uni.

const VERTEX = `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`

// Bruit simplex 3D (Ian McEwan, Ashima Arts, licence MIT), puis le mélange des nappes.
const FRAGMENT = `#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uPointer;
uniform vec3 uBackground;
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uC;
uniform vec3 uTint;
uniform float uTintMix;
uniform float uStrength;
uniform float uPulse;
uniform vec2 uPulseAt;
out vec4 outColor;

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;

  // Le pointeur pousse doucement les nappes devant lui.
  float toPointer = distance(uv, uPointer);
  vec2 q = uv * 0.85 + 0.06 * (uv - uPointer) * exp(-toPointer * toPointer * 5.0);
  q += 0.32 * vec2(snoise(vec3(q * 0.8, uTime)), snoise(vec3(q * 0.8 + 7.3, uTime)));

  float a = 0.5 + 0.5 * snoise(vec3(q * 0.7, uTime * 1.3));
  float b = 0.5 + 0.5 * snoise(vec3(q * 0.6 + 19.1, uTime * 1.1 + 4.0));
  float c = 0.5 + 0.5 * snoise(vec3(q * 0.9 - 11.4, uTime * 0.9 + 9.0));

  vec3 color = uBackground;
  color = mix(color, uA, uStrength * smoothstep(0.45, 0.95, a));
  color = mix(color, uB, uStrength * smoothstep(0.55, 1.0, b));
  color = mix(color, uC, uStrength * smoothstep(0.55, 1.0, c));

  // Couleur du verdict : elle gagne les nappes, plus fort là où elles sont denses.
  float wash = uTintMix * (0.3 + 0.7 * smoothstep(0.2, 0.9, a * 0.6 + b * 0.4));
  color = mix(color, uTint, wash * 0.7);

  // Halo sous le pointeur.
  color = mix(color, uTint, 0.16 * exp(-toPointer * toPointer * 9.0));

  // Onde d'un verdict : un anneau qui s'élargit depuis son point de départ, puis s'éteint.
  if (uPulse >= 0.0) {
    float radius = uPulse * 2.4;
    float toRing = distance(uv, uPulseAt) - radius;
    float ring = exp(-toRing * toRing * 40.0) * (1.0 - uPulse);
    color = mix(color, uTint, clamp(ring * 0.85, 0.0, 1.0));
  }

  outColor = vec4(color, 1.0);
}`

/**
 * Ambiances du fond : la teinte (une variable --field-* de tokens.css), sa part dans les nappes
 * et leur vitesse.
 */
export const MOODS = {
  idle: { tint: '--field-idle', mix: 0, speed: 0.038 },
  approve: { tint: '--field-approve', mix: 1, speed: 0.05 },
  reject: { tint: '--field-reject', mix: 1, speed: 0.05 },
  training: { tint: '--field-idle', mix: 0.55, speed: 0.16 },
}

const PULSE_SECONDS = 2
// Des nappes floues n'ont pas besoin de tous les pixels de l'écran.
const MAX_PIXEL_RATIO = 1

/** « #e8b45a » devient [0.91, 0.71, 0.35]. null si le texte n'est pas une couleur #rrggbb. */
export function hexToRgb(text) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(text).trim())
  if (match === null) return null
  const value = Number.parseInt(match[1], 16)
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255]
}

/**
 * Lance le fond animé dans un canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {{still?: boolean}} [options]  still : une seule image, redessinée seulement au besoin
 * @returns {{setMood: (mood: string) => void, pulse: (x: number, y: number) => void, destroy: () => void}|null}
 *   null sans WebGL 2
 */
export function createField(canvas, { still = false } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' })
  if (!gl) return null
  const program = buildProgram(gl)
  if (!program) return null

  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'aPosition')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  const uniform = (name) => gl.getUniformLocation(program, name)
  const locations = {
    resolution: uniform('uResolution'),
    time: uniform('uTime'),
    pointer: uniform('uPointer'),
    background: uniform('uBackground'),
    a: uniform('uA'),
    b: uniform('uB'),
    c: uniform('uC'),
    tint: uniform('uTint'),
    tintMix: uniform('uTintMix'),
    strength: uniform('uStrength'),
    pulse: uniform('uPulse'),
    pulseAt: uniform('uPulseAt'),
  }

  // Couleurs du thème, lues une fois dans tokens.css.
  const style = getComputedStyle(document.documentElement)
  const color = (name, fallback) => hexToRgb(style.getPropertyValue(name)) ?? fallback
  const white = [1, 1, 1]
  const theme = {
    background: color('--field-bg', [0.96, 0.96, 0.95]),
    a: color('--field-a', white),
    b: color('--field-b', white),
    c: color('--field-c', white),
    strength: Number.parseFloat(style.getPropertyValue('--field-strength')) || 0.8,
    tints: {},
  }
  for (const { tint } of Object.values(MOODS)) theme.tints[tint] = color(tint, white)

  let mood = MOODS.idle
  // Valeurs affichées, qui rejoignent peu à peu celles de l'ambiance demandée.
  const shown = { tint: [...theme.tints[mood.tint]], mix: 0, speed: mood.speed, pointer: [0, 0] }
  let pointerTarget = [0, 0]
  let time = Math.random() * 40
  let pulseStart = null
  let pulseAt = [0, 0]
  let last = null
  let frame = null

  // Du repère de la page (pixels) au repère du shader : centré, hauteur 1, y vers le haut.
  function toField(clientX, clientY) {
    const { width, height } = canvas.getBoundingClientRect()
    return [(clientX - width / 2) / height, (height / 2 - clientY) / height]
  }

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
    const width = Math.round(canvas.clientWidth * ratio)
    const height = Math.round(canvas.clientHeight * ratio)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      gl.viewport(0, 0, width, height)
    }
  }

  function draw(now) {
    frame = null
    const elapsed = last === null ? 0 : Math.min((now - last) / 1000, 0.1)
    last = now

    // Rapprochement vers l'ambiance demandée, indépendant de la cadence d'affichage.
    const ease = still ? 1 : 1 - Math.exp(-elapsed * 3)
    const target = theme.tints[mood.tint]
    for (let index = 0; index < 3; index += 1) shown.tint[index] += (target[index] - shown.tint[index]) * ease
    shown.mix += (mood.mix - shown.mix) * ease
    shown.speed += (mood.speed - shown.speed) * ease
    const follow = still ? 1 : 1 - Math.exp(-elapsed * 4)
    shown.pointer[0] += (pointerTarget[0] - shown.pointer[0]) * follow
    shown.pointer[1] += (pointerTarget[1] - shown.pointer[1]) * follow
    time += elapsed * shown.speed

    let pulse = -1
    if (pulseStart !== null) {
      pulse = (now - pulseStart) / 1000 / PULSE_SECONDS
      if (pulse >= 1) {
        pulse = -1
        pulseStart = null
      }
    }

    resize()
    gl.uniform2f(locations.resolution, canvas.width, canvas.height)
    gl.uniform1f(locations.time, time)
    gl.uniform2f(locations.pointer, shown.pointer[0], shown.pointer[1])
    gl.uniform3fv(locations.background, theme.background)
    gl.uniform3fv(locations.a, theme.a)
    gl.uniform3fv(locations.b, theme.b)
    gl.uniform3fv(locations.c, theme.c)
    gl.uniform3fv(locations.tint, shown.tint)
    gl.uniform1f(locations.tintMix, shown.mix)
    gl.uniform1f(locations.strength, theme.strength)
    gl.uniform1f(locations.pulse, pulse)
    gl.uniform2f(locations.pulseAt, pulseAt[0], pulseAt[1])
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    if (!still && document.visibilityState === 'visible') requestDraw()
  }

  function requestDraw() {
    if (frame === null) frame = requestAnimationFrame(draw)
  }

  const onPointer = (event) => {
    pointerTarget = toField(event.clientX, event.clientY)
  }
  const onVisible = () => {
    // Au retour sur la page, le temps passé ailleurs ne fait pas sauter les nappes.
    last = null
    requestDraw()
  }
  if (!still) window.addEventListener('pointermove', onPointer, { passive: true })
  window.addEventListener('resize', requestDraw)
  document.addEventListener('visibilitychange', onVisible)

  requestDraw()

  return {
    setMood(name) {
      mood = MOODS[name] ?? MOODS.idle
      requestDraw()
    },
    pulse(clientX, clientY) {
      if (still) return
      pulseAt = toField(clientX, clientY)
      pulseStart = performance.now()
      requestDraw()
    },
    destroy() {
      if (frame !== null) cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('resize', requestDraw)
      document.removeEventListener('visibilitychange', onVisible)
    },
  }
}

function buildProgram(gl) {
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null
}
