/**
 * Display preferences of the Manager V3 (#266, board « Compte · Affichage »): four motion switches stored per
 * browser, next to the theme (appearance.ts). They only change how things move, never what is shown. Each one is an
 * attribute on <html>, read by src/styles/motion.css; `prefers-reduced-motion` wins over all of them in CSS.
 * The boot script in index.html applies the stored value before first paint (parity tested in display.test.ts).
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
 * Ambient ships « Fixe » (Philippe, 9 December 2026, QA #268): the drift is opt-in in Affichage, so no frame-rate
 * guard is needed and nothing moves by default behind the operator's work.
 */
export const DEFAULT_DISPLAY: DisplayPreferences = { motion: 'full', ambient: 'still', scroll: 'on', transitions: 'on' }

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
    ambient: record.ambient === 'moving' ? 'moving' : DEFAULT_DISPLAY.ambient,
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
  dispose(): void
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
