/**
 * Display preferences of the Manager V3 (#266, board « Compte · Affichage »): four motion switches stored per
 * browser, next to the theme (appearance.ts). They only change how things move, never what is shown. Each one is an
 * attribute on <html>, read by src/styles/motion.css; `prefers-reduced-motion` wins over all of them in CSS.
 * The boot script in index.html applies the stored value before first paint (parity tested in display.boot.test.ts).
 */

export type MotionPreference = 'full' | 'reduced'
export type AmbientPreference = 'moving' | 'still'
export type Switch = 'on' | 'off'

export interface DisplayPreferences {
  readonly motion: MotionPreference
  readonly ambient: AmbientPreference
  readonly scroll: Switch
  readonly transitions: Switch
}

export const DISPLAY_STORAGE_KEY = 'aegis.manager.display'

/**
 * Ambient ships « En mouvement », under a guard (#266 acceptance: « holds 50 fps, otherwise defaults to Still »): while
 * nobody has chosen, `probeAmbient` measures the first two seconds of drift and falls back to « Fixe » below 50 frames
 * per second, on this browser only and without storing it. An explicit choice in Affichage always wins.
 */
export const DEFAULT_DISPLAY: DisplayPreferences = { motion: 'full', ambient: 'moving', scroll: 'on', transitions: 'on' }

const ATTRIBUTES: Readonly<Record<keyof DisplayPreferences, string>> = {
  motion: 'data-motion',
  ambient: 'data-ambient',
  scroll: 'data-scroll-motion',
  transitions: 'data-transitions',
}

export function parseDisplayPreferences(value: unknown): DisplayPreferences {
  let parsed: unknown = null
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value)
    } catch {
      parsed = null
    }
  }
  const record = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {}
  return {
    motion: record.motion === 'reduced' ? 'reduced' : DEFAULT_DISPLAY.motion,
    ambient: record.ambient === 'still' ? 'still' : record.ambient === 'moving' ? 'moving' : DEFAULT_DISPLAY.ambient,
    scroll: record.scroll === 'off' ? 'off' : DEFAULT_DISPLAY.scroll,
    transitions: record.transitions === 'off' ? 'off' : DEFAULT_DISPLAY.transitions,
  }
}

function storageOf(win: Window): Storage | null {
  try {
    return win.localStorage
  } catch {
    return null
  }
}

export function readStoredDisplay(win: Window): DisplayPreferences {
  try {
    return parseDisplayPreferences(storageOf(win)?.getItem(DISPLAY_STORAGE_KEY) ?? null)
  } catch {
    return DEFAULT_DISPLAY
  }
}

function writeStoredDisplay(win: Window, preferences: DisplayPreferences): void {
  try {
    storageOf(win)?.setItem(DISPLAY_STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    // The choice still applies to this page when the browser refuses to persist it.
  }
}

export function applyDisplay(root: HTMLElement, preferences: DisplayPreferences): void {
  for (const key of Object.keys(ATTRIBUTES) as (keyof DisplayPreferences)[]) root.setAttribute(ATTRIBUTES[key], preferences[key])
}

export interface DisplayController {
  getSnapshot(): DisplayPreferences
  subscribe(listener: () => void): () => void
  set<K extends keyof DisplayPreferences>(key: K, value: DisplayPreferences[K]): void
  /** Applies « Fixe » for this page without storing it, unless the ambient was chosen explicitly. */
  fallBackToStill(): void
  dispose(): void
}

export const AMBIENT_MIN_FPS = 50
const PROBE_MS = 2000

/** True when the stored preferences carry an explicit ambient choice. */
export function ambientChosen(win: Window): boolean {
  try {
    const parsed: unknown = JSON.parse(storageOf(win)?.getItem(DISPLAY_STORAGE_KEY) ?? 'null')
    return typeof parsed === 'object' && parsed !== null && ['moving', 'still'].includes((parsed as Record<string, unknown>).ambient as string)
  } catch {
    return false
  }
}

/**
 * Counts animation frames for two seconds while the drift runs and the tab is seen. Below 50 per second, the ambient
 * falls back to « Fixe » for this page. Returns a function that stops the probe.
 */
export function probeAmbient(win: Window, controller: DisplayController, minFps = AMBIENT_MIN_FPS): () => void {
  if (ambientChosen(win) || controller.getSnapshot().ambient !== 'moving' || motionReduced(win) || typeof win.requestAnimationFrame !== 'function') return () => {}
  let frames = 0
  let start: number | null = null
  let handle = 0
  const tick = (now: number) => {
    if (win.document.visibilityState === 'hidden') {
      start = null
      frames = 0
    } else if (start === null) start = now
    else {
      frames += 1
      if (now - start >= PROBE_MS) {
        if ((frames * 1000) / (now - start) < minFps) controller.fallBackToStill()
        return
      }
    }
    handle = win.requestAnimationFrame(tick)
  }
  handle = win.requestAnimationFrame(tick)
  return () => win.cancelAnimationFrame(handle)
}

/** Also marks a hidden tab on <html> (`data-page-hidden`), so the ambient drift pauses while nobody sees it. */
export function createDisplayController(win: Window = window): DisplayController {
  const listeners = new Set<() => void>()
  const doc = win.document
  const root = doc.documentElement
  let snapshot = readStoredDisplay(win)

  const onVisibility = () => root.toggleAttribute('data-page-hidden', doc.visibilityState === 'hidden')
  doc.addEventListener('visibilitychange', onVisibility)
  onVisibility()
  applyDisplay(root, snapshot)

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(key, value) {
      if (snapshot[key] === value) return
      snapshot = { ...snapshot, [key]: value }
      writeStoredDisplay(win, snapshot)
      applyDisplay(root, snapshot)
      listeners.forEach((listener) => listener())
    },
    fallBackToStill() {
      if (ambientChosen(win) || snapshot.ambient === 'still') return
      snapshot = { ...snapshot, ambient: 'still' }
      applyDisplay(root, snapshot)
      listeners.forEach((listener) => listener())
    },
    dispose() {
      doc.removeEventListener('visibilitychange', onVisibility)
      listeners.clear()
    },
  }
}

/** True when animations should be reduced, whatever the reason: the Display panel or the operating system. */
export function motionReduced(win: Window = window): boolean {
  if (win.document.documentElement.getAttribute('data-motion') === 'reduced') return true
  try {
    return typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}
