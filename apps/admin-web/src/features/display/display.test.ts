import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installMatchMedia } from '../../test/matchMedia'
import { DEFAULT_DISPLAY, DISPLAY_STORAGE_KEY, applyDisplay, createDisplayController, motionReduced, parseDisplayPreferences, probeAmbient, readStoredDisplay } from './display'

const root = document.documentElement
const ATTRIBUTES = ['data-motion', 'data-ambient', 'data-scroll-motion', 'data-transitions', 'data-page-hidden']

function attributes() {
  return Object.fromEntries(ATTRIBUTES.map((name) => [name, root.getAttribute(name)]))
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  localStorage.clear()
  for (const name of ATTRIBUTES) root.removeAttribute(name)
  installMatchMedia(window, false)
})

afterEach(() => {
  localStorage.clear()
  setVisibility('visible')
})

describe('display preferences', () => {
  it('defaults to everything moving, and reads only the values it knows', () => {
    expect(parseDisplayPreferences(null)).toEqual(DEFAULT_DISPLAY)
    expect(parseDisplayPreferences('not json')).toEqual(DEFAULT_DISPLAY)
    expect(parseDisplayPreferences('{"motion":"wild","ambient":"still","scroll":"off","transitions":1}')).toEqual({
      motion: 'full',
      ambient: 'still',
      scroll: 'off',
      transitions: 'on',
    })
  })

  it('applies each setting at once, stores it, and finds it again after a reload', () => {
    const controller = createDisplayController(window)
    let notified = 0
    controller.subscribe(() => notified++)
    controller.set('motion', 'reduced')
    controller.set('ambient', 'still')
    controller.set('scroll', 'off')
    controller.set('transitions', 'off')
    controller.set('transitions', 'off')
    expect(notified).toBe(4)
    expect(attributes()).toMatchObject({ 'data-motion': 'reduced', 'data-ambient': 'still', 'data-scroll-motion': 'off', 'data-transitions': 'off' })
    controller.dispose()

    // A reload: a new controller reads what was stored.
    for (const name of ATTRIBUTES) root.removeAttribute(name)
    const reloaded = createDisplayController(window)
    expect(reloaded.getSnapshot()).toEqual({ motion: 'reduced', ambient: 'still', scroll: 'off', transitions: 'off' })
    expect(root.getAttribute('data-ambient')).toBe('still')
    reloaded.dispose()
  })

  it('still applies a choice the browser refuses to store', () => {
    const refusing = Object.create(window, {
      localStorage: {
        get() {
          throw new Error('blocked')
        },
      },
    }) as Window
    expect(readStoredDisplay(refusing)).toEqual(DEFAULT_DISPLAY)
    applyDisplay(root, { ...DEFAULT_DISPLAY, ambient: 'still' })
    expect(root.getAttribute('data-ambient')).toBe('still')
  })

  it('marks a hidden tab so the ambient drift pauses, and unmarks it when it is seen again', () => {
    const controller = createDisplayController(window)
    setVisibility('hidden')
    expect(root.hasAttribute('data-page-hidden')).toBe(true)
    setVisibility('visible')
    expect(root.hasAttribute('data-page-hidden')).toBe(false)
    controller.dispose()
  })

  it('reduces motion when the panel says so or when the system asks for it', () => {
    expect(motionReduced(window)).toBe(false)
    root.setAttribute('data-motion', 'reduced')
    expect(motionReduced(window)).toBe(true)
    root.setAttribute('data-motion', 'full')
    const reduced = (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }) as MediaQueryList
    expect(motionReduced(Object.create(window, { matchMedia: { value: reduced } }) as Window)).toBe(true)
  })
})

describe('motion.css honours every switch', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/styles/motion.css'), 'utf8')
  const base = readFileSync(resolve(process.cwd(), 'src/styles/base.css'), 'utf8')

  it.each([
    [":root[data-ambient='still'] .ag-ambient::after", 'animation: none'],
    [":root[data-motion='reduced'] .ag-ambient::after", 'animation: none'],
    [':root[data-page-hidden] .ag-ambient::after', 'animation-play-state: paused'],
    [":root[data-transitions='off'] .ag-page-enter", 'animation: none'],
    [":root[data-motion='reduced'] .ag-page-enter", 'animation-name: ag-fade'],
    [":root[data-motion='reduced'] .ag-arrive", 'animation-name: ag-fade'],
  ])('%s → %s', (selector, declaration) => {
    const start = css.indexOf(selector)
    expect(start, selector).toBeGreaterThanOrEqual(0)
    expect(css.slice(start, css.indexOf('}', start))).toContain(declaration)
  })

  it('recomposes on scroll only when it is on, motion is full and the system allows motion', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*:root\[data-scroll-motion='on'\]:not\(\[data-motion='reduced'\]\)/)
  })

  it('lets the system preference turn every animation off', () => {
    expect(base).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation[^;]*: [^;]*(none|0\.01ms|0s)/)
  })
})

describe('index.html display boot script', () => {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')
  const bootScript = /<script id="display-boot">([\s\S]*?)<\/script>/.exec(html)?.[1]

  it('exists and uses the same storage key', () => {
    expect(bootScript).toContain(`'${DISPLAY_STORAGE_KEY}'`)
  })

  it.each([null, 'garbage', '{}', '{"motion":"reduced"}', '{"motion":"reduced","ambient":"still","scroll":"off","transitions":"off"}', '{"ambient":"moving","scroll":"maybe"}'])(
    'matches display.ts for stored %s',
    (stored) => {
      if (stored !== null) localStorage.setItem(DISPLAY_STORAGE_KEY, stored)
      new Function(bootScript ?? '')()
      const fromBoot = attributes()
      for (const name of ATTRIBUTES) root.removeAttribute(name)
      applyDisplay(root, readStoredDisplay(window))
      expect(fromBoot).toEqual(attributes())
    },
  )
})

describe('ambient frame-rate guard (#266: holds 50 fps, otherwise Still)', () => {
  function fakeFrames(intervalMs: number) {
    let now = 0
    const queue: FrameRequestCallback[] = []
    const win = Object.create(window, {
      requestAnimationFrame: { value: (callback: FrameRequestCallback) => queue.push(callback) },
      cancelAnimationFrame: { value: () => queue.splice(0) },
    }) as Window
    const run = (ms: number) => {
      for (const end = now + ms; now < end && queue.length > 0; ) {
        now += intervalMs
        queue.shift()?.(now)
      }
    }
    return { win, run }
  }

  it('falls back to « Fixe » below 50 fps, for this page only, without storing it', () => {
    const controller = createDisplayController(window)
    const { win, run } = fakeFrames(25)
    probeAmbient(win, controller)
    run(2500)
    expect(controller.getSnapshot().ambient).toBe('still')
    expect(root.getAttribute('data-ambient')).toBe('still')
    expect(localStorage.getItem(DISPLAY_STORAGE_KEY)).toBeNull()
    controller.dispose()
  })

  it('keeps the drift at 60 fps', () => {
    const controller = createDisplayController(window)
    const { win, run } = fakeFrames(1000 / 60)
    probeAmbient(win, controller)
    run(2500)
    expect(controller.getSnapshot().ambient).toBe('moving')
    controller.dispose()
  })

  it('never overrides an explicit choice', () => {
    localStorage.setItem(DISPLAY_STORAGE_KEY, JSON.stringify({ ambient: 'moving' }))
    const controller = createDisplayController(window)
    const { win, run } = fakeFrames(40)
    probeAmbient(win, controller)
    run(2500)
    controller.fallBackToStill()
    expect(controller.getSnapshot().ambient).toBe('moving')
    controller.dispose()
  })
})
