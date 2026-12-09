import type { ReactNode } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../Link'
import { PageHeading } from '../PageHeading'
import { CountMark, type CountTone } from './CountMark'
import { sectionOf, type SectionId } from './navigation'
import type { SectionBadge } from './sectionBadges'

/**
 * V3 page head (#266 boards): the title, a lighter accent word, and on the right the read instant and « Actualiser ».
 * Page help is no longer a button here: it is the « ? » of the bar (ManagerShell `help`).
 */
export function PageHead({ title, accent, actions }: { readonly title: ReactNode; readonly accent?: ReactNode; readonly actions?: ReactNode }) {
  return (
    <header className="ag-v3-head">
      <PageHeading className="ag-v3-head__title">
        {title}
        {accent !== undefined && (
          <>
            {' '}
            <span className="ag-v3-head__accent">{accent}</span>
          </>
        )}
      </PageHeading>
      {actions !== undefined && <div className="ag-v3-head__actions">{actions}</div>}
    </header>
  )
}

export interface SectionCount {
  readonly badge: SectionBadge
  readonly tone: CountTone
  /** Appended to the tab's name for assistive technologies, e.g. « , 3 à traiter ». Empty when there is nothing. */
  readonly speech: string
}

/**
 * Sub-tabs of the current entry (Parc: Équipements · Casiers; Activité: Prêts · Anomalies · Audit), then the page's
 * own tools on the right. A single-section entry (Aujourd'hui) shows no tabs. The current tab is the page itself.
 */
export function SectionTabs({
  currentPath,
  counts,
  children,
}: {
  readonly currentPath: string
  readonly counts?: Partial<Record<SectionId, SectionCount>>
  readonly children?: ReactNode
}) {
  const { m } = useI18n()
  const here = sectionOf(currentPath)
  const tabs = here !== null && here.group.sections.length > 1 ? here.group.sections : null
  if (tabs === null && children === undefined) return null
  return (
    <div className="ag-v3-tools">
      {tabs !== null && here !== null && (
        <nav className="ag-subnav" aria-label={m.bar.groups[here.group.id]}>
          {tabs.map((tab) => {
            const count = counts?.[tab.id]
            const name = m.shell.sections[tab.id]
            return (
              <Link
                key={tab.id}
                to={tab.path}
                aria-current={tab.id === here.section.id ? 'page' : undefined}
                aria-label={count !== undefined && count.speech !== '' ? `${name}${count.speech}` : undefined}
              >
                {name}
                {count !== undefined && <CountMark badge={count.badge} tone={count.tone} />}
              </Link>
            )
          })}
        </nav>
      )}
      {children !== undefined && <div className="ag-v3-tools__end">{children}</div>}
    </div>
  )
}
