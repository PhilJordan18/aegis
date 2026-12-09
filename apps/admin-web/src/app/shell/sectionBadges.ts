import { useNavBadges, type NavBadge } from '../../features/overview/navBadges'
import { useI18n } from '../../i18n/useI18n'
import type { Messages } from '../../i18n/messages'

export type SectionBadge = NavBadge

export interface SpokenBadge {
  readonly badge: SectionBadge
  /** Appended to the link's name (« , 2 ouvertes »); empty when nothing is shown. */
  readonly speech: string
}

function sum(a: NavBadge, b: NavBadge): NavBadge {
  if (a.kind === 'unavailable' || b.kind === 'unavailable') {
    // A known count beside an unknown one is « at least N », never N.
    const known = (a.kind === 'count' ? a.n : 0) + (b.kind === 'count' ? b.n : 0)
    return known > 0 ? { kind: 'count', n: known, partial: true } : { kind: 'unavailable' }
  }
  if (a.kind === 'none') return b
  if (b.kind === 'none') return a
  return { kind: 'count', n: a.n + b.n, partial: a.partial || b.partial }
}

function anomaliesSpeech(badge: NavBadge, m: Messages): string {
  if (badge.kind === 'none') return ''
  if (badge.kind === 'unavailable') return m.shell.anomaliesBadgeUnavailable
  return m.shell.anomaliesBadge({ count: badge.n })
}

function lateSpeech(badge: NavBadge, m: Messages): string {
  if (badge.kind === 'none') return ''
  if (badge.kind === 'unavailable') return m.shell.lateBadgeUnavailable
  return badge.partial ? m.shell.lateBadgePartial({ count: badge.n }) : m.shell.lateBadge({ count: badge.n })
}

function activitySpeech(badge: NavBadge, m: Messages): string {
  if (badge.kind === 'none') return ''
  if (badge.kind === 'unavailable') return m.bar.activityBadgeUnavailable
  return badge.partial ? m.bar.activityBadgePartial({ count: badge.n }) : m.bar.activityBadge({ count: badge.n })
}

/**
 * The counts of the bar and of the Activité sub-tabs (§1.6): open anomalies and overdue loans, read with the Vue
 * d'ensemble's keys. The Activité entry adds both; a failed read makes its sum « N+ » or a dot, never a zero.
 */
export function useSectionBadges(): { readonly activity: SpokenBadge; readonly anomalies: SpokenBadge; readonly late: SpokenBadge } {
  const { m } = useI18n()
  const { anomalies, late } = useNavBadges()
  const activity = sum(anomalies, late)
  return {
    activity: { badge: activity, speech: activitySpeech(activity, m) },
    anomalies: { badge: anomalies, speech: anomaliesSpeech(anomalies, m) },
    late: { badge: late, speech: lateSpeech(late, m) },
  }
}
