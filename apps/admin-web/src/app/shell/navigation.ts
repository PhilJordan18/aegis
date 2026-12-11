import { pathOf, type RouteId } from '../routes'

/**
 * Manager V3 information architecture (#266): three entries in the bar, sub-tabs inside Parc and Activité. Every
 * former section is reachable in at most two clicks: its entry, then its sub-tab (or directly, for the first one).
 */
export type GroupId = 'today' | 'fleet' | 'activity'
export type SectionId = 'overview' | 'equipment' | 'lockers' | 'reservationsLoans' | 'anomalies' | 'audit'

export interface Section {
  readonly id: SectionId
  readonly path: string
  /** Other paths that belong to the section (the design-review preview of Équipements). */
  readonly aliases: readonly string[]
}

export interface Group {
  readonly id: GroupId
  /** The entry opens the group's first section. */
  readonly sections: readonly Section[]
}

function section(id: SectionId, route: Exclude<RouteId, 'notFound'>, aliases: readonly string[] = []): Section {
  return { id, path: pathOf(route), aliases }
}

export const GROUPS: readonly Group[] = [
  { id: 'today', sections: [section('overview', 'overview')] },
  {
    id: 'fleet',
    sections: [
      // Design-review builds show the static preview of Équipements; its address belongs to the same section.
      __AEGIS_PREVIEW__ ? section('equipment', 'equipmentPreview', [pathOf('equipment')]) : section('equipment', 'equipment'),
      section('lockers', 'lockers'),
    ],
  },
  { id: 'activity', sections: [section('reservationsLoans', 'reservationsLoans'), section('anomalies', 'anomalies'), section('audit', 'audit')] },
]

export function entryPath(group: Group): string {
  const first = group.sections[0]
  if (!first) throw new Error(`Group ${group.id} has no section`)
  return first.path
}

export function sectionOf(path: string): { readonly group: Group; readonly section: Section } | null {
  for (const group of GROUPS) {
    for (const candidate of group.sections) {
      if (candidate.path === path || candidate.aliases.includes(path)) return { group, section: candidate }
    }
  }
  return null
}

export const TODAY_PATH = pathOf('overview')
