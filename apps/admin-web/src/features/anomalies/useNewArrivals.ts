import { useState } from 'react'

interface Arrivals {
  readonly viewKey: string
  readonly items: readonly { readonly id: string; readonly detectedAt: string }[]
  readonly seen: ReadonlySet<string>
  readonly latest: string | null
  readonly fresh: ReadonlySet<string>
}

const NONE: ReadonlySet<string> = new Set()

const latestOf = (items: Arrivals['items'], from: string | null): string | null =>
  items.reduce<string | null>((latest, item) => (latest === null || Date.parse(item.detectedAt) > Date.parse(latest) ? item.detectedAt : latest), from)

/**
 * The anomalies that arrived in this view while it was open (#266: one glow per new anomaly). The first read of a
 * view marks nothing; afterwards an id is new only once, and only when detected after everything this view had
 * shown, so a row that moves up when another leaves the page is not taken for an arrival. `items` is undefined while
 * the view has no read of its own (loading, or the previous page kept on screen).
 */
export function useNewArrivals(viewKey: string, items: Arrivals['items'] | undefined): ReadonlySet<string> {
  const [state, setState] = useState<Arrivals | null>(null)
  if (items !== undefined && (state === null || state.viewKey !== viewKey || state.items !== items)) {
    const sameView = state !== null && state.viewKey === viewKey
    const fresh = sameView
      ? new Set(items.filter((item) => !state.seen.has(item.id) && (state.latest === null || Date.parse(item.detectedAt) > Date.parse(state.latest))).map((item) => item.id))
      : NONE
    const seen = new Set(sameView ? state.seen : NONE)
    for (const item of items) seen.add(item.id)
    setState({ viewKey, items, seen, latest: latestOf(items, sameView ? state.latest : null), fresh })
  }
  return state !== null && state.viewKey === viewKey ? state.fresh : NONE
}
