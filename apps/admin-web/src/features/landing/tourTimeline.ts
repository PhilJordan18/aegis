/**
 * Timeline of the hub tour: scroll progress p (0 at the top of the tour, 1 at its end) to the frame
 * shown and the opacity of each overlay. The phases are those of the three.js prototype that the
 * Blender render reproduces (docs/design/landing-hub-render/aegis_render.py renders frame f at
 * p = f / (FRAME_COUNT - 1)), so text and picture stay in step.
 */
export const FRAME_COUNT = 240
/** Size of the rendered frames, in pixels. */
export const FRAME_SIZE = { width: 1280, height: 720 } as const
/** Parts named by the chapters, the rail and the callouts, in tour order. */
export const PART_IDS = ['door', 'controller', 'reader', 'latch', 'power'] as const
export type PartId = (typeof PART_IDS)[number]

const P = { heroEnd: 0.04, connStart: 0.045, cellsOut: 0.16, exploded: 0.36, chapStart: 0.4, chapLen: 0.09, rebuild: 0.86, done: 0.95 }

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value))
/** Hermite ease of `value` between `a` and `b`, 0 before and 1 after. */
export const smooth = (a: number, b: number, value: number) => {
  const t = clamp((value - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export interface TourState {
  readonly frame: number
  readonly hero: number
  readonly connect: number
  readonly chapters: readonly number[]
  /** Index of the chapter in focus, or -1 between chapters. */
  readonly focus: number
  readonly rail: number
  readonly callouts: readonly number[]
  readonly finale: number
}

export function tourState(progress: number): TourState {
  const p = clamp(progress)
  let focus = -1
  let weight = 0
  PART_IDS.forEach((_, index) => {
    const start = P.chapStart + index * P.chapLen
    const k = smooth(start, start + 0.02, p) * (1 - smooth(start + P.chapLen - 0.02, start + P.chapLen, p))
    if (k > weight) {
      weight = k
      focus = index
    }
  })
  const overview = smooth(P.exploded - 0.02, P.exploded + 0.02, p) * (1 - smooth(P.chapStart - 0.02, P.chapStart + 0.005, p))
  return {
    frame: Math.round(p * (FRAME_COUNT - 1)),
    hero: 1 - smooth(0.01, P.heroEnd, p),
    connect: smooth(P.connStart, P.connStart + 0.015, p) * (1 - smooth(P.cellsOut - 0.01, P.cellsOut + 0.01, p)),
    chapters: PART_IDS.map((_, index) => {
      const start = P.chapStart + index * P.chapLen
      return smooth(start + 0.005, start + 0.02, p) * (1 - smooth(start + P.chapLen - 0.025, start + P.chapLen - 0.006, p))
    }),
    focus: weight > 0.3 ? focus : -1,
    rail: smooth(P.chapStart - 0.02, P.chapStart, p) * (1 - smooth(P.rebuild - 0.02, P.rebuild, p)),
    callouts: PART_IDS.map((_, index) => Math.max(overview, index === focus ? weight : 0)),
    finale: smooth(P.done - 0.01, 0.99, p),
  }
}

export interface FrameFit {
  readonly scale: number
  readonly x: number
  readonly y: number
}

/**
 * Where a frame sits in a stage of `width` × `height` CSS pixels. Landscape stages are covered, as the
 * prototype's camera was framed for them; portrait stages enlarge the frame and centre it on the hub,
 * which sits right of the frame centre. Frames are transparent, so an uncovered edge never shows.
 * On portrait stages `hero` (the hero copy's opacity, 0 to 1) lowers the frame below the title,
 * which fills the top of a phone screen.
 */
export function frameFit(width: number, height: number, hero = 0): FrameFit {
  const { width: iw, height: ih } = FRAME_SIZE
  if (width / height >= 1.2) {
    const scale = Math.max(width / iw, height / ih)
    return { scale, x: (width - iw * scale) / 2, y: (height - ih * scale) / 2 }
  }
  const scale = (width / iw) * 1.7
  return { scale, x: width / 2 - 0.68 * iw * scale, y: height * (0.36 + 0.3 * hero) - (ih * scale) / 2 }
}

/** Stage position of a callout anchor given in camera view space (x from the left, y from the bottom). */
export function anchorAt(fit: FrameFit, [u, v]: readonly [number, number]): readonly [number, number] {
  return [fit.x + u * FRAME_SIZE.width * fit.scale, fit.y + (1 - v) * FRAME_SIZE.height * fit.scale]
}
