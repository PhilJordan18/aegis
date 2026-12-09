import { useEffect, useState } from 'react'
import { motionReduced } from './display'

/** `--ag-motion-count` of tokens.css, used when the stylesheet is not there to read (unit tests). */
const FALLBACK_MS = 600

function countDuration(): number {
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--ag-motion-count').trim()
    const ms = raw.endsWith('ms') ? Number.parseFloat(raw) : raw.endsWith('s') ? Number.parseFloat(raw) * 1000 : Number.NaN
    return Number.isFinite(ms) && ms > 0 ? ms : FALLBACK_MS
  } catch {
    return FALLBACK_MS
  }
}

const easeOut = (t: number) => 1 - (1 - t) ** 3

interface Track {
  readonly value: number | null
  /** The value shown before this one; null when there was none, or when it was not a complete count. */
  readonly from: number | null
  readonly animate: boolean
}

/**
 * The big figure of Today (#266): after a re-read it counts from the old value to the new one over
 * `--ag-motion-count`. It never counts from or into a figure that was not a complete read (`null`: pending, failed,
 * « N+ »), never on the first value, and not at all when motion is reduced (Display panel or the operating system).
 * Only the drawn figure moves: callers give assistive technologies the final value, at once.
 */
export function useCountUp(value: number | null): number | null {
  const [track, setTrack] = useState<Track>({ value, from: null, animate: false })
  const [frame, setFrame] = useState<{ readonly track: Track; readonly shown: number } | null>(null)

  // A new value starts a new track during render (React's « state from the previous render »), so the first frame
  // already shows the old value instead of flashing the new one. An interrupted count resumes from what was drawn.
  let current = track
  if (track.value !== value) {
    const from = drawn(track, frame)
    current = { value, from, animate: from !== null && value !== null && from !== value && !motionReduced() }
    setTrack(current)
  }

  useEffect(() => {
    const { from, value: to, animate } = track
    if (!animate || from === null || to === null) return
    const duration = countDuration()
    let start: number | null = null
    let handle = 0
    const step = (now: number) => {
      start ??= now
      const progress = Math.min(1, (now - start) / duration)
      setFrame({ track, shown: Math.round(from + (to - from) * easeOut(progress)) })
      if (progress < 1) handle = requestAnimationFrame(step)
    }
    handle = requestAnimationFrame(step)
    return () => cancelAnimationFrame(handle)
  }, [track])

  return drawn(current, frame)
}

function drawn(track: Track, frame: { readonly track: Track; readonly shown: number } | null): number | null {
  if (track.value === null) return null
  if (frame !== null && frame.track === track) return frame.shown
  return track.animate && track.from !== null ? track.from : track.value
}
