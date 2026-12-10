import { readonly, ref } from 'vue'

export type GlassMode = 'webgl' | 'css' | 'off'

export interface GlassCapabilityOptions {
  /** Override mode for tests or diagnostics; omits runtime WebGL probing when set. */
  forceMode?: GlassMode
}

const currentMode = ref<GlassMode>('css')
export const glassMode = readonly(currentMode)

let activeListeners = 0
let cachedWebGL: boolean | null = null
let activeTransparencyMedia: MediaQueryList | null = null
let activeTransparencyHandler: (() => void) | null = null

/** Probe whether a WebGL2 context can be created in the current webview. */
export function canUseWebGL2(doc: Pick<Document, 'createElement'> = document): boolean {
  try {
    if (typeof document !== 'undefined' && doc === document && typeof WebGL2RenderingContext === 'undefined') {
      return false
    }
    const canvas = doc.createElement('canvas') as HTMLCanvasElement
    if (typeof canvas.getContext !== 'function') return false
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
    })
    if (!gl) return false
    const lose = gl.getExtension('WEBGL_lose_context')
    lose?.loseContext()
    return true
  } catch {
    return false
  }
}

/** Decide the effective rendering mode from capability and OS accessibility flags. */
export function resolveGlassMode(
  webglSupported: boolean,
  reducedTransparency: boolean,
  forceMode?: GlassMode,
): GlassMode {
  if (forceMode === 'off') return 'off'
  if (reducedTransparency) return 'off'
  if (forceMode === 'css') return 'css'
  if (forceMode === 'webgl') return webglSupported ? 'webgl' : 'css'
  return webglSupported ? 'webgl' : 'css'
}

function queryMedia(query: string): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null
  const mql = window.matchMedia(query)
  // Ignore unkeyed test stubs (e.g. prefers-color-scheme mocks) that omit .media.
  if (!mql || mql.media !== query) return null
  return mql
}

/**
 * Initialize runtime glass capability detection and sync `html[data-simlab-glass]`.
 * Reference-counted across multiple mount hooks on the same document; passing
 * `forceMode` re-evaluates immediately for tests and diagnostics.
 */
export function initGlassCapability(options: GlassCapabilityOptions = {}): () => void {
  const root = document.documentElement
  const force = options.forceMode

  if (force !== undefined) {
    const media = queryMedia('(prefers-reduced-transparency: reduce)')
    const webgl = force === 'off' || force === 'css' ? false : canUseWebGL2(document)
    const next = resolveGlassMode(webgl, Boolean(media?.matches), force)
    currentMode.value = next
    root.dataset.simlabGlass = next
    return () => {
      // Forced override cleanup leaves shared state intact unless nothing else is active.
    }
  }

  const apply = () => {
    const media = activeTransparencyMedia ?? queryMedia('(prefers-reduced-transparency: reduce)')
    if (cachedWebGL === null) cachedWebGL = canUseWebGL2(document)
    const next = resolveGlassMode(cachedWebGL, Boolean(media?.matches))
    currentMode.value = next
    root.dataset.simlabGlass = next
  }

  if (activeListeners === 0) {
    activeTransparencyMedia = queryMedia('(prefers-reduced-transparency: reduce)')
    cachedWebGL = canUseWebGL2(document)
    activeTransparencyHandler = () => {
      if (!activeTransparencyMedia?.matches) {
        cachedWebGL = canUseWebGL2(document)
      }
      apply()
    }
    activeTransparencyMedia?.addEventListener('change', activeTransparencyHandler)
  }

  activeListeners++
  apply()

  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    activeListeners = Math.max(0, activeListeners - 1)
    if (activeListeners === 0) {
      if (activeTransparencyMedia && activeTransparencyHandler) {
        activeTransparencyMedia.removeEventListener('change', activeTransparencyHandler)
      }
      activeTransparencyMedia = null
      activeTransparencyHandler = null
      cachedWebGL = null
    }
  }
}
