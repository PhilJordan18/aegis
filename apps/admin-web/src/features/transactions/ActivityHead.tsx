import type { ReactNode } from 'react'
import { pathOf } from '../../app/routes'
import { PageHead, SectionTabs } from '../../app/shell/PageHead'
import { useSectionBadges } from '../../app/shell/sectionBadges'
import { FORMAT_LOCALE } from '../../i18n/locale'
import { useI18n } from '../../i18n/useI18n'
import './activity.css'

export type ActivitySection = 'reservationsLoans' | 'anomalies' | 'audit'

/**
 * Head of the three Activité pages (#266 boards V3Prets, V3Activite, V3Audit): « Activité » with the section as its
 * lighter accent, the read instant and « Actualiser » on the right, then the help panel, then the sub-tabs with their
 * counts (overdue loans in the unknown tone, open anomalies in the anomaly tone) and the page tools on the right.
 */
export function ActivityHead({ section, actions, help, tools }: { readonly section: ActivitySection; readonly actions?: ReactNode; readonly help?: ReactNode; readonly tools?: ReactNode }) {
  const { m, locale } = useI18n()
  const badges = useSectionBadges()
  const name = m.shell.sections[section]
  const accent = name.charAt(0).toLocaleLowerCase(FORMAT_LOCALE[locale]) + name.slice(1)
  return (
    <>
      <PageHead title={m.bar.groups.activity} accent={accent} actions={actions} />
      {help}
      <SectionTabs
        currentPath={pathOf(section)}
        counts={{ reservationsLoans: { ...badges.late, tone: 'unknown' }, anomalies: { ...badges.anomalies, tone: 'anomaly' } }}
      >
        {tools}
      </SectionTabs>
    </>
  )
}
