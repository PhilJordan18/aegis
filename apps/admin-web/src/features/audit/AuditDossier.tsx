import { useId, type CSSProperties, type Ref } from 'react'
import { Link } from '../../app/Link'
import { transactionHref } from '../transactions/transactionHref'
import { useI18n } from '../../i18n/useI18n'
import { ReadOnlyMark } from '../../ui/ReadOnlyMark'
import { StatusChip } from '../../ui/StatusChip'
import { detailItems, type DetailValueView } from './auditDetailItems'
import { actorView, eventLabel, fullTimeOf, resultChip, stateLabel } from './auditPresentation'
import { SubjectName } from './SubjectName'
import { TechnicalDetails, type TechnicalRow } from '../labels/TechnicalDetails'
import { useLabelIndex } from '../labels/useLabelIndex'
import { useRecompose } from '../display/useRecompose'
import { failureReasonLabel } from '../transactions/failureReason'
import { auditHref, type AuditFilters } from './auditFilters'
import type { AuditEventView } from './contract'

interface AuditDossierProps {
  /** Undefined while the first page loads. */
  readonly event: AuditEventView | undefined
  /** The filters of the screen: the links add to them, they never silently drop one. */
  readonly filters: AuditFilters
  /** Focus target after a selection on a stacked layout. */
  readonly focusRef?: Ref<HTMLDivElement>
}

/**
 * Dossier of one event: everything the contract sends, as sent; `details` are its allowlisted scalar leaves only, read only. Codes
 * (event type, subject type, result, reason, states) are shown here only, beside their label. Nothing is completed: a missing operation, reason, result, detail or
 * piece of evidence is said to be missing (handoff §6, states.md §5).
 */
export function AuditDossier({ event, filters, focusRef }: AuditDossierProps) {
  const i18n = useI18n()
  const { m } = i18n
  const t = m.audit
  const titleId = useId()
  const labels = useLabelIndex()
  const card = useRecompose<HTMLElement>()

  if (event === undefined) {
    return (
      <section ref={card} className="ag-card ag-act-card ag-dossier" aria-label={t.selectedOverline} aria-busy="true">
        <div className="ag-dossier__skel" aria-hidden="true">
          <span className="ag-sk ag-act-sk ag-act-sk--title" />
          <span className="ag-sk ag-act-sk ag-act-sk--block" />
          <span className="ag-sk ag-act-sk ag-act-sk--facts" />
        </div>
      </section>
    )
  }

  const actor = actorView(event.actor, i18n)
  const technical: TechnicalRow[] = [
    { label: t.factId, value: event.id },
    ...(actor.kind === 'user' ? [{ label: t.techActor, value: actor.id }] : []),
    { label: t.techSubjectType, value: event.subjectType },
    { label: t.techSubject, value: event.subjectId },
    ...(event.operationId === null ? [] : [{ label: t.techOperation, value: event.operationId }]),
  ]
  const chip = resultChip(event.result, i18n)
  const rows = detailItems(event.details, i18n)
  const transition = event.fromState !== null && event.toState !== null ? { from: event.fromState, to: event.toState } : null

  return (
    <section ref={card} className="ag-card ag-act-card ag-dossier" aria-labelledby={titleId}>
      <div className="ag-dossier__scroll ag-arrive" style={{ '--ag-i': 1 } as CSSProperties} tabIndex={0} role="group" aria-labelledby={titleId} ref={focusRef}>
        <p className="ag-overline">{t.selectedOverline}</p>
        <h2 className="ag-dossier__title" id={titleId}>
          {eventLabel(event.eventType, i18n)}
        </h2>
        <p className="ag-dossier__sub">{fullTimeOf(event.occurredAt, i18n)}</p>
        <p className="ag-sec-title ag-au-readonly">
          <ReadOnlyMark />
        </p>

        <div className="ag-diag ag-diag--none">
          {chip !== null ? (
            <div className="ag-diag__row">
              <StatusChip role={chip.role} icon={chip.icon} size="lg">
                {chip.label}
              </StatusChip>
            </div>
          ) : (
            <p className="ag-diag__reason">{t.noResult}</p>
          )}
          {transition !== null && (
            <>
              <p className="ag-diag__lead ag-au-codes">
                <code>{transition.from}</code>
                <span className="ag-au-arrow" aria-hidden="true">
                  →
                </span>
                <span className="ag-sr-only"> {t.toState} </span>
                <code>{transition.to}</code>
              </p>
              <p className="ag-diag__note">
                {stateLabel(transition.from, i18n)} → {stateLabel(transition.to, i18n)}
              </p>
            </>
          )}
        </div>

        <section className="ag-au-sec" aria-labelledby={`${titleId}-facts`}>
          <h3 className="ag-sec-title" id={`${titleId}-facts`}>
            {t.factsTitle}
          </h3>
          <dl className="ag-facts ag-au-facts">
            <div>
              <dt>{t.factTime}</dt>
              <dd className="ag-tnum">{fullTimeOf(event.occurredAt, i18n)}</dd>
            </div>
            <div>
              <dt>{t.factEventType}</dt>
              <dd>
                <code className="ag-au-id">{event.eventType}</code>
              </dd>
            </div>
            <div>
              <dt>{t.factActor}</dt>
              <dd>{actor.name}</dd>
              {actor.kind === 'system' && <dd className="ag-help">{t.actorSystemHelp}</dd>}
              {actor.kind === 'unreadable' && <dd className="ag-help">{t.actorUnreadableHelp}</dd>}
            </div>
            <div>
              <dt>{t.factSubject}</dt>
              <dd>
                <SubjectName subjectType={event.subjectType} subjectId={event.subjectId} labels={labels} />
              </dd>
            </div>
            <div>
              <dt>{t.factOperation}</dt>
              <dd>{event.operationId === null ? t.noOperation : <SubjectName subjectType="LOCKER_OPERATION" subjectId={event.operationId} labels={labels} />}</dd>
            </div>
            <div>
              <dt>{t.factResult}</dt>
              <dd>{event.result === null ? t.noResult : <code className="ag-au-id">{event.result}</code>}</dd>
            </div>
            <div>
              <dt>{t.factReason}</dt>
              <dd>
                {event.reason === null ? (
                  t.noReason
                ) : (
                  <>
                    {failureReasonLabel(event.reason, i18n) !== null && <>{failureReasonLabel(event.reason, i18n)} </>}
                    <code className="ag-au-id">{event.reason}</code>
                  </>
                )}
              </dd>
            </div>
          </dl>
          <ul className="ag-au-links">
            {event.operationId !== null && (
              <li>
                <Link className="ag-link" to={transactionHref({ view: 'operations', selectedId: event.operationId })}>
                  {t.openOperation}
                </Link>
              </li>
            )}
            {event.operationId !== null && (
              <li>
                <Link className="ag-link" to={auditHref({ ...filters, operationId: event.operationId })}>
                  {t.filterOnOperation}
                </Link>
              </li>
            )}
            <li>
              <Link className="ag-link" to={auditHref({ ...filters, subjectType: event.subjectType, subjectId: event.subjectId })}>
                {t.filterOnSubject}
              </Link>
            </li>
          </ul>
        </section>

        <section className="ag-au-sec" aria-labelledby={`${titleId}-details`}>
          <h3 className="ag-sec-title" id={`${titleId}-details`}>
            {t.detailsTitle}
          </h3>
          {rows.length === 0 ? (
            <p>{event.details.omitted === 0 ? t.detailsNone : t.detailsOmitted({ count: event.details.omitted })}</p>
          ) : (
            <>
              <p className="ag-au-note">{t.detailsHelp}</p>
              <dl className="ag-facts ag-au-facts">
                {rows.map((row) => (
                  <div key={row.id}>
                    <dt>{row.label ?? <code className="ag-au-id">{row.key}</code>}</dt>
                    {row.kind === 'row' && (
                      <dd className={row.value.instant !== null ? 'ag-tnum' : undefined}>
                        <DetailValue value={row.value} />
                      </dd>
                    )}
                    {row.kind === 'change' && (
                      <dd>
                        <span className="ag-sr-only">{t.detailBefore} </span>
                        <DetailValue value={row.before} />{' '}
                        <span className="ag-au-arrow" aria-hidden="true">
                          →
                        </span>
                        <span className="ag-sr-only"> {t.detailAfter} </span>
                        <DetailValue value={row.after} />
                      </dd>
                    )}
                    {row.kind === 'list' &&
                      row.values.map((value, index) => (
                        <dd key={index}>
                          <DetailValue value={value} />
                        </dd>
                      ))}
                  </div>
                ))}
              </dl>
              {event.details.omitted > 0 && <p className="ag-au-note">{t.detailsOmitted({ count: event.details.omitted })}</p>}
            </>
          )}
        </section>

        <section className="ag-au-sec" aria-labelledby={`${titleId}-evidence`}>
          <h3 className="ag-sec-title" id={`${titleId}-evidence`}>
            {t.evidenceTitle}
          </h3>
          <p className="ag-au-note">{t.evidenceNote}</p>
        </section>

        <TechnicalDetails rows={technical} />
        <p className="ag-act-note">{t.immutable}</p>
      </div>
    </section>
  )
}

function DetailValue({ value }: { readonly value: DetailValueView }) {
  return (
    <>
      {value.instant !== null ? <time dateTime={value.instant}>{value.text}</time> : value.raw ? <code className="ag-au-id">{value.text}</code> : value.text}
      {value.code !== null && (
        <>
          {' '}
          <code className="ag-au-id">{value.code}</code>
        </>
      )}
    </>
  )
}
