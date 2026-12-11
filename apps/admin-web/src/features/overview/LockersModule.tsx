import type { UseQueryResult } from '@tanstack/react-query'
import { Fragment, useRef, useState } from 'react'
import { Link } from '../../app/Link'
import { pathOf } from '../../app/routes'
import { useI18n } from '../../i18n/useI18n'
import { Alert } from '../../ui/Alert'
import { StatusChip } from '../../ui/StatusChip'
import { UNRECOGNIZED } from '../catalog/contract'
import { StaleNotice } from '../catalog/StaleNotice'
import type { AdminLockerPage, AdminLockerView } from '../custody/contract'
import type { LockerStatus } from '../lockers/contract'
import { connectionChip, doorLine, lockLine, windowView } from '../lockers/lockerPresentation'
import { transactionTimes } from '../transactions/transactionPresentation'
import { LAB_TIME_ZONE } from '../catalog/assetPresentation'
import { ScheduleDialog } from '../schedule/ScheduleDialog'
import { Button } from '../../ui/Button'
import { ModuleAlert, OverviewModule } from './OverviewModule'
import { readOf, type BlockRead } from './overviewModel'

interface LockersBlockProps {
  readonly read: BlockRead<AdminLockerPage>
  readonly statuses: ReadonlyMap<string, UseQueryResult<LockerStatus, Error>>
  readonly retrying: boolean
  readonly onRetry: () => void
  /** Place in the page's arrival order (#266). */
  readonly order: number
}

/**
 * Locker block: the connection and the cells exactly as the server evaluated them (09 §8.6, §16.1), beside the
 * equipment the locker list places in each cell. Nothing is derived: no cell is « free » or « occupied » from a missing
 * signal, and a reading authorizes no opening.
 */
export function LockersBlock({ read, statuses, retrying, onRetry, order }: LockersBlockProps) {
  const { m } = useI18n()
  const t = m.overview
  const page = read.kind === 'ready' ? read.value : null
  return (
    <OverviewModule
      title={t.lockersTitle}
      className="ag-ov__mod--locker"
      order={order}
      read={read}
      retrying={retrying}
      onRetry={onRetry}
      headEnd={
        <Link className="ag-link ag-ov__headlink" to={pathOf('lockers')}>
          {t.viewLocker}
        </Link>
      }
    >
      {page !== null && page.items.length === 0 && <p className="ag-ov__empty">{t.noLockers}</p>}
      {page?.items.map((locker, index) => (
        <Fragment key={locker.id}>
          {index > 0 && <hr className="ag-sep" />}
          <LockerSummary locker={locker} status={statuses.get(locker.id)} />
        </Fragment>
      ))}
    </OverviewModule>
  )
}

function LockerSummary({ locker, status }: { readonly locker: AdminLockerView; readonly status: UseQueryResult<LockerStatus, Error> | undefined }) {
  const i18n = useI18n()
  const { m } = i18n
  const t = m.overview
  const read = status === undefined ? ({ kind: 'pending' } as const) : readOf(status)
  const codeRef = useRef<HTMLSpanElement>(null)
  const sessions = useRef(0)
  const [editor, setEditor] = useState<{ readonly session: number; readonly open: boolean } | null>(null)
  const [outcome, setOutcome] = useState('')

  if (read.kind === 'pending') {
    return (
      <div className="ag-ov__lk" aria-hidden="true">
        <div className="ag-ov__lkline">
          <span className="ag-sk ag-ov__skname" />
          <span className="ag-sk ag-ov__skchip" />
        </div>
        <div className="ag-ov__cells">
          <span className="ag-sk ag-ov__skcell" />
          <span className="ag-sk ag-ov__skcell" />
        </div>
      </div>
    )
  }
  if (read.kind === 'failed') {
    return (
      <div className="ag-ov__alert">
        <p className="ag-ov__lkcode">{locker.code}</p>
        <ModuleAlert failure={read.failure} onRetry={() => void status?.refetch()} retrying={status?.isFetching ?? false} />
      </div>
    )
  }
  const live = read.value
  const chip = connectionChip(live.connectionStatus, i18n)
  const times = transactionTimes(i18n)
  const window = windowView(live.currentWindow, i18n)
  const online = live.connectionStatus === 'ONLINE'
  const windowText =
    window.kind === 'open'
      ? t.windowOpen({ time: window.closesAt ?? '' })
      : window.kind === 'closed'
        ? window.nextOpensAt === null
          ? t.windowClosedNoNext
          : t.windowClosed({ time: window.nextOpensAt })
        : m.lockers.noSchedule
  // §2.3: the one case where an administrator is expected to act here: no zone, or the window is closed.
  const scheduleExpected = live.currentWindow.timeZone === null || !live.currentWindow.open
  const placed = new Map(locker.compartments.map((compartment) => [compartment.id, compartment.currentAsset?.assetCode ?? null]))

  return (
    <div className="ag-ov__lk">
      <div className="ag-ov__lkline">
        <span className="ag-ov__lkcode" tabIndex={-1} ref={codeRef}>
          {locker.code}
        </span>
        <span className="ag-ov__lkchips">
          <StatusChip role={chip.role} icon={chip.icon}>
            {chip.label}
          </StatusChip>
          {read.stale && (
            <span className="ag-ov__stalechip">
              <StatusChip role="unknown" icon="status-clock">
                {m.pageTools.notRefreshed}
              </StatusChip>
            </span>
          )}
        </span>
      </div>
      <div className="ag-ov__lkstatus">
        <p className="ag-ov__sub ag-tnum">{live.lastSeenAt === null ? m.lockers.neverSignal : m.lockers.lastSignal({ time: times.zoned(live.lastSeenAt) })}</p>
        <p className="ag-ov__sub">{windowText}</p>
        {!online && <p className="ag-ov__sub">{t.lastKnown}</p>}
        {scheduleExpected && (
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setOutcome('')
                sessions.current += 1
                setEditor({ session: sessions.current, open: true })
              }}
            >
              {m.schedule.edit}
            </Button>
          </div>
        )}
        <p className="ag-sr-only" role="status">
          {outcome}
        </p>
        {editor !== null && (
          <ScheduleDialog
            key={editor.session}
            open={editor.open}
            lockerId={live.lockerId}
            lockerCode={locker.code}
            suggestedZone={live.currentWindow.timeZone ?? LAB_TIME_ZONE}
            onClose={() => setEditor({ ...editor, open: false })}
            onSaved={() => {
              setEditor({ ...editor, open: false })
              setOutcome(m.schedule.saved({ code: locker.code }))
            }}
          />
        )}
      </div>
      {/* Board V3: one small card per cell. Online, each says when the server observed it; otherwise it is a memory. */}
      <ul className="ag-ov__cells" aria-label={m.lockers.compartmentsCaption({ code: locker.code })}>
        {live.compartments.map((cell) => {
          const expected = placed.get(cell.id)
          return (
            <li key={cell.id} className={online ? 'ag-ov__cell' : 'ag-ov__cell ag-ov__cell--memory'}>
              <span className="ag-ov__cellcode">
                <span className="ag-sr-only">{t.cell} </span>
                {cell.code}
              </span>
              <span>
                {doorLine(cell.doorState, i18n)} · {lockLine(cell.lockState, i18n)}
              </span>
              <span className="ag-ov__cellasset">
                <span className="ag-sr-only">{t.expectedAsset}, </span>
                {expected === undefined ? t.placementUnknown : expected === null ? t.noAsset : <span className="ag-ov__code">{expected}</span>}
              </span>
              <span className="ag-ov__cellwhen ag-tnum">{!online ? t.cellLastKnown : cell.lastObservedAt === null ? null : t.cellObservedAt({ time: times.clock(cell.lastObservedAt) })}</span>
            </li>
          )
        })}
      </ul>
      <p className="ag-ov__sub">{m.lockers.evaluatedNote({ time: times.zoned(live.evaluatedAt) })}</p>
      {read.stale && (
        <div className="ag-ov__lkstale ag-ov__stale">
          <StaleNotice
            evaluatedAt={times.readAt(read.readAt)}
            body={(time) => t.staleBody({ time })}
            retrying={status?.isFetching ?? false}
            onRetry={() => void status?.refetch()}
            returnFocus={() => codeRef.current?.focus()}
          />
        </div>
      )}
    </div>
  )
}

/** Persistent notice above the blocks while a locker is not online (sections.md §5.1): its values are a memory. */
export function LockerConnectionBanners({ lockers, statuses }: { readonly lockers: AdminLockerPage | undefined; readonly statuses: ReadonlyMap<string, UseQueryResult<LockerStatus, Error>> }) {
  const i18n = useI18n()
  const { m } = i18n
  const times = transactionTimes(i18n)
  const banners = (lockers?.items ?? []).flatMap((locker) => {
    const live = statuses.get(locker.id)?.data
    // An unrecognized value is neither online nor offline: it is not announced as either.
    if (live === undefined || live.connectionStatus === UNRECOGNIZED || live.connectionStatus === 'ONLINE') return []
    return [{ id: locker.id, code: locker.code, status: live }]
  })
  if (banners.length === 0) return null
  return (
    <div className="ag-ov__banners">
      {banners.map(({ id, code, status }) =>
        status.connectionStatus === 'OFFLINE' ? (
          <Alert key={id} kind="warning" icon="status-offline" title={m.overview.lockerOfflineTitle({ code })}>
            <p>{status.lastSeenAt === null ? m.lockers.neverSignal : m.overview.lockerOfflineBody({ time: times.zoned(status.lastSeenAt) })}</p>
          </Alert>
        ) : (
          <Alert key={id} kind="warning" icon="status-offline" title={m.overview.lockerUnknownTitle({ code })}>
            <p>{m.overview.lockerUnknownBody}</p>
          </Alert>
        ),
      )}
    </div>
  )
}
