import { TEMPO_CSS, getGlassEngine } from './vendor/engine'

export type GlassMaterial = 'clear' | 'tinted'
export type GlassDroplet = 'none' | 'apart' | 'merged'

/**
 * Fine-tuning of the glass. Read on every frame: changing a value redraws the glass without
 * rebuilding it. Colours and frost apply to clear glass.
 */
export type GlassOptics = {
  tintColor?: string
  borderColor?: string
  borderAlpha?: number
  borderWidth?: number
  outlineColor?: string
  outlineAlpha?: number
  outlineWidth?: number
  frostMix?: number
  frostEdge?: number
  saturation?: number
  clearBlur?: number
  clearBlurEdge?: number
  refraction?: number
  bendMode?: 'edge' | 'radial' | 'bezel'
  bendDepth?: number
  bendCurve?: number
  dispersion?: number
  magnify?: number
  zoom?: number
  rimShine?: number
  light?: number
  rim?: number
  rimWidth?: number
  bevel?: number
  fresnel?: number
  inner?: number
  reflection?: number
  caustic?: number
  mirror?: number
  cursorLight?: boolean
  shadow?: number
  shadowSoftness?: number
  shadowOffset?: number
  shadowFlush?: boolean
  dark?: {
    tint?: number
    tintColor?: string
    borderColor?: string
    borderAlpha?: number
    outlineColor?: string
    outlineAlpha?: number
  }
}

export type GlassLayerProps = {
  material?: GlassMaterial
  droplet?: GlassDroplet
  tint?: number
  blur?: number
  backdrop?: string
  live?: boolean
  slack?: number | { x?: number; y?: number; fixedWidth?: boolean }
  except?: string
  trigger?: string
  disabled?: boolean
  swell?: boolean
  pulse?: unknown
  pulseHold?: number
  pull?: boolean
  restHeight?: number
  optics?: GlassOptics
}

export const lightOf = new WeakMap<Element, () => void>()

/** Lights the glass layer of this host once, at its centre, with no press behind it. */
export const lightGlass = (host: Element) => lightOf.get(host)?.()

const SETTLE = { after: 120, apart: 50 }
let settleFrom = 0
let movedAt = 0

export function markGlassMoved(at: number) {
  movedAt = at
}

export function settleAfterMs() {
  return SETTLE.after
}

export function whenSettled(hold: (timer: number) => void, take: () => void) {
  const settle = () => {
    const wait = Math.max(settleFrom, movedAt + SETTLE.after) - performance.now()
    if (wait > 0) return hold(window.setTimeout(settle, wait))
    settleFrom = performance.now() + SETTLE.apart
    hold(0)
    take()
  }
  hold(window.setTimeout(settle, SETTLE.after))
}

export const GLASS_CSS = `
${TEMPO_CSS}
@layer components{:where([data-glass-host]){position:relative;isolation:isolate}}
[data-glass-host],[data-glass-anchor]{-webkit-tap-highlight-color:transparent}
[data-glass-host][data-glass-ready]{background:transparent!important;border-color:transparent!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
@keyframes glass-marquee{to{transform:translateX(-50%)}}
[data-glass-marquee]{animation:glass-marquee var(--glass-marquee-duration,5s) linear infinite}
@keyframes glass-in{from{opacity:0;filter:blur(3px);transform:translateY(4px)}}
[data-glass-in]{animation:glass-in var(--glass-swap-time,.38s) var(--glass-swap-ease,cubic-bezier(.2,.8,.2,1)) both}
@keyframes glass-letter{from{opacity:0;filter:blur(10px) brightness(0)}}
[data-glass-letter]{animation:glass-letter var(--glass-letter-time,.4s) var(--glass-letter-ease,ease-out) both;animation-delay:calc(var(--glass-c,0) * .01s)}
@keyframes glass-draw{from{stroke-dashoffset:25}}
[data-glass-draw]{stroke-dasharray:25;animation:glass-draw .42s cubic-bezier(.65,0,.35,1) .12s both}
@keyframes glass-spin{to{transform:rotate(1turn)}}
[data-glass-spin]{animation:glass-spin .8s linear infinite}
[data-glass-ready] [data-glass-fallback]{visibility:hidden}
[data-glass-ready] [data-glass-fallback] [data-glass-marquee]{animation:none}
@keyframes glass-fade{from{opacity:0}}
@keyframes glass-breathe{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){[data-glass-marquee],[data-glass-draw]{animation:none}[data-glass-in],[data-glass-letter]{animation:glass-fade .15s ease-out both}[data-glass-spin]{animation:glass-breathe 1.6s ease-in-out infinite}}
`

/** Inject GLASS_CSS once per document so <canvas> remains the host's first child. */
export function ensureGlassStyles(doc: Document = document) {
  if (doc.querySelector('style[data-liquid-glass="1"]')) return
  const style = doc.createElement('style')
  style.dataset.liquidGlass = '1'
  style.textContent = GLASS_CSS
  doc.head.append(style)
}

const followed = new WeakSet<Element>()

export function followGlass(root: Element) {
  const engine = getGlassEngine()
  if (!engine || followed.has(root)) return
  followed.add(root)
  const placed = new Map<Element, string>()
  let still = 0
  engine.drive((dt) => {
    let moved = false
    const hosts = Array.from(root.querySelectorAll('[data-glass-host]'))
    const list = root.matches('[data-glass-host]') ? [root, ...hosts] : hosts
    for (const el of list) {
      const box = el.getBoundingClientRect()
      const at = `${box.left.toFixed(2)}|${box.top.toFixed(2)}|${box.width.toFixed(2)}|${box.height.toFixed(2)}`
      if (at === placed.get(el)) continue
      placed.set(el, at)
      el.dispatchEvent(new Event('glass-measure'))
      moved = true
    }
    still = moved ? 0 : still + dt
    if (still < 0.25 && root.isConnected) return true
    followed.delete(root)
    return false
  })
}
