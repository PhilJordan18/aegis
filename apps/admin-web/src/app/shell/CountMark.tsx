import type { SectionBadge } from './sectionBadges'

export type CountTone = 'anomaly' | 'unknown' | 'blocked' | 'neutral'

/** Hidden from assistive technologies: the link's name carries the count. Unavailable is a dot, never a zero (§1.6). */
export function CountMark({ badge, tone }: { readonly badge: SectionBadge; readonly tone: CountTone }) {
  if (badge.kind === 'none') return null
  if (badge.kind === 'unavailable') return <span className="ag-count ag-count--dot" aria-hidden="true" />
  return (
    <span className={tone === 'anomaly' ? 'ag-count' : `ag-count ag-count--${tone}`} aria-hidden="true">
      {badge.n}
      {badge.partial ? '+' : ''}
    </span>
  )
}
