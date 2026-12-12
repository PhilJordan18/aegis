import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { PlacementLabel } from '../labels/labelIndex'
import { useCellPlacements } from '../labels/useLabelIndex'
import type { Messages } from '../../i18n/messages'
import { useI18n } from '../../i18n/useI18n'
import { Icon, type IconName } from '../../ui/Icon'
import { ReadOnlyMark } from '../../ui/ReadOnlyMark'
import { StatusChip } from '../../ui/StatusChip'
import { classifyCatalogFailure } from '../catalog/catalogFailure'
import { StaleNotice } from '../catalog/StaleNotice'
import { LAB_TIME_ZONE } from '../catalog/assetPresentation'
import { useRecompose } from '../display/useRecompose'
import { ScheduleDialog } from '../schedule/ScheduleDialog'
import { Button, ButtonLink } from '../../ui/Button'
import { DossierActions } from '../../ui/Callout'
import { DEVICE_ERRORS_LIMIT, type CompartmentStatus, type DeviceError, type LockerStatus } from './contract'
import { NO_FILTERS, transactionHref } from '../transactions/transactionHref'
import { LockerAlert } from './LockerAlert'
import { ManagerOpenAction } from './ManagerOpenDialog'
import {
  asLastKnown,
  chipRole,
  connectionChip,
  connectionNote,
  doorLine,
  doorState,
  errorCodeLabel,
  errorPlace,
  evaluatedTimeLabel,
  hasUnrecognizedValue,
  linkState,
  lockLine,
  lockState,
  readerLine,
  readerState,
  severityChip,
  signalHeadline,
  technicalInstantLabel,
  windowView,
  type StateView,
  type WindowView,
} from './lockerPresentation'
import { useLockerStatus } from './useLockerStatus'

/**
 * Status of one locker (PHY-01 #29, 09 §8.6, §16.1): connection, operating window and compartments, exactly as the
 * server evaluated them, as a V3 card (board V3ParcCasiers). The writes are the operating schedule (CFG-02 #28,
 * 09 §13), through its editor, and the Manager's remote opening of a compartment (ADR-021, 09 §16.3), the single
 * exception of 09 §25, through its confirmation. Nothing here changes a state or forces a readiness.
 */
export function LockerStatusPanel({ lockerId, index = 0 }: { readonly lockerId: string; readonly index?: number }) {
  const i18n = useI18n()
  const { m } = i18n
  const query = useLockerStatus(lockerId)
  const titleId = useId()
  const failure = query.isError ? classifyCatalogFailure(query.error) : null
  // A refresh the server refuses (403, 404) leaves no stale data: the locker can no longer be read.
  const gone = query.isRefetchError && (failure?.kind === 'forbidden' || failure?.kind === 'notFound')
  const locker = gone ? undefined : query.data
  const stale = query.isRefetchError && !gone

  // The card itself is the stable place focus goes to when the control that had it leaves the page: the retry button of a
  // first-load alert (the skeleton replaces it while it runs), or a stale notice whose refresh is answered 403 or 404.
  // The same element recomposes when it scrolls into view.
  const sectionRef = useRecompose<HTMLElement>()
  // The stale notice that had focus is gone: its target exists only after this commit, the title when the locker is still
  // shown and the card when the answer took the data away.
  const focusLost = useRef(false)
  useLayoutEffect(() => {
    if (!focusLost.current) return
    focusLost.current = false
    ;(document.getElementById(titleId) ?? sectionRef.current)?.focus()
  })
  function retryFromAlert() {
    sectionRef.current?.focus()
    void query.refetch()
  }

  // Announced once, then only when the connection state changes: the same text on a refresh is not read again.
  const connectionLabel = locker === undefined ? null : connectionChip(locker.connectionStatus, i18n).label
  const announcement =
    locker !== undefined && connectionLabel !== null
      ? m.lockers.announce({ code: locker.code, connection: connectionLabel })
      : query.isPending
        ? m.lockers.loadingStatus
        : ''

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      className="ag-card ag-lk-card ag-lk"
      {...(locker === undefined ? { 'aria-label': m.lockers.statusLabel } : { 'aria-labelledby': titleId })}
      aria-busy={query.isPending || undefined}
    >
      <p className="ag-sr-only" role="status">
        {announcement}
      </p>
      {locker === undefined ? (
        failure !== null ? (
          <div className="ag-lk__alert">
            <LockerAlert failure={failure} onRetry={retryFromAlert} />
          </div>
        ) : (
          <LockerSkeleton />
        )
      ) : (
        <LockerBody
          locker={locker}
          titleId={titleId}
          index={index}
          stale={stale}
          retrying={query.isFetching}
          onRetry={() => void query.refetch()}
          returnFocus={() => (focusLost.current = true)}
        />
      )}
    </section>
  )
}

/** The final shapes of a locker card while it is read: never a zero, never a state. */
export function LockerSkeleton() {
  return (
    <div className="ag-lk-sk" aria-hidden="true">
      <span className="ag-sk ag-lk-sk__chip" />
      <span className="ag-sk ag-lk-sk__title" />
      <span className="ag-sk ag-lk-sk__big" />
      <span className="ag-lk-sk__cells">
        <span className="ag-sk" />
        <span className="ag-sk" />
      </span>
    </div>
  )
}

interface LockerBodyProps {
  readonly locker: LockerStatus
  readonly titleId: string
  readonly index: number
  readonly stale: boolean
  readonly retrying: boolean
  readonly onRetry: () => void
  readonly returnFocus: () => void
}

function LockerBody({ locker, titleId, index, stale, retrying, onRetry, returnFocus }: LockerBodyProps) {
  const i18n = useI18n()
  const { m } = i18n
  const chip = connectionChip(locker.connectionStatus, i18n)
  const note = connectionNote(locker.connectionStatus, i18n)
  const window = windowView(locker.currentWindow, i18n)
  // One editor instance per opening (a new `key`): it reads the schedule again and starts from the server's version.
  // It stays mounted once closed, so the dialog can give focus back to its opener.
  const [editor, setEditor] = useState<{ readonly session: number; readonly open: boolean } | null>(null)
  const sessions = useRef(0)
  const [outcome, setOutcome] = useState('')

  return (
    <div className="ag-lk__body ag-arrive" style={{ '--ag-i': index } as CSSProperties}>
      {stale && (
        <div className="ag-lk__stale">
          <StaleNotice evaluatedAt={evaluatedTimeLabel(locker, i18n)} retrying={retrying} onRetry={onRetry} returnFocus={returnFocus} />
        </div>
      )}
      <div className="ag-lk-card__top">
        <StatusChip role={chip.role} icon={chip.icon}>
          {chip.label}
        </StatusChip>
        <span className="ag-lk-card__go" aria-hidden="true">
          <Icon name="go" />
        </span>
      </div>
      <div className="ag-lk-card__names">
        <h2 className="ag-lk__title" id={titleId} tabIndex={-1}>
          {/* The name stays « name · code » for assistive technologies; the board writes the code first and the name under it. */}
          {locker.name !== '' && (
            <>
              <span className="ag-sr-only">{locker.name} ·</span>{' '}
            </>
          )}
          <span className="ag-lk__code">{locker.code}</span>
        </h2>
        {locker.name !== '' && (
          <p className="ag-lk-card__name" aria-hidden="true">
            {locker.name}
          </p>
        )}
      </div>
      <Signal locker={locker} />
      {note !== null && <p className="ag-lk-card__note ag-lk-card__note--unknown">{note}</p>}
      {hasUnrecognizedValue(locker) && <p className="ag-lk-card__note ag-lk-card__note--unknown">{m.equipment.unrecognizedNote}</p>}
      <hr className="ag-sep" />
      <Compartments locker={locker} />
      <div className="ag-lk-card__foot">
        <div className="ag-lk-card__window">
          <p>{windowLine(window, m)}</p>
          {window.zone !== null && <p className="ag-lk-card__zone">{m.lockers.zoneNote({ zone: window.zone })}</p>}
        </div>
        {/* §3.6: the locker's two existing actions; neither sends anything to the locker. */}
        <DossierActions label={m.lockers.actionsLabel}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setOutcome('')
              setEditor({ session: ++sessions.current, open: true })
            }}
          >
            {m.schedule.edit}
          </Button>
          <ButtonLink
            variant="secondary"
            size="sm"
            to={transactionHref({ view: 'operations', filters: { ...NO_FILTERS, lockerId: locker.lockerId } })}
          >
            {/* The board's short word is what shows; the link keeps its full name, which contains that word (WCAG 2.5.3). */}
            <span aria-hidden="true">{m.lockers.operationsShort}</span>
            <span className="ag-sr-only">{m.lockers.operationsOfLocker}</span>
          </ButtonLink>
        </DossierActions>
      </div>
      <p className="ag-sr-only" role="status">
        {outcome}
      </p>
      {editor !== null && (
        <ScheduleDialog
          key={editor.session}
          open={editor.open}
          lockerId={locker.lockerId}
          lockerCode={locker.code}
          suggestedZone={locker.currentWindow.timeZone ?? LAB_TIME_ZONE}
          onClose={() => setEditor({ ...editor, open: false })}
          onSaved={() => {
            setEditor({ ...editor, open: false })
            setOutcome(m.schedule.saved({ code: locker.code }))
          }}
        />
      )}
      <DeviceErrors locker={locker} />
    </div>
  )
}

function windowLine(view: WindowView, m: Messages): string {
  if (view.kind === 'noSchedule') return m.lockers.noSchedule
  if (view.kind === 'open') return view.closesAt === null ? m.lockers.windowOpen : m.lockers.windowOpenUntil({ time: view.closesAt })
  return view.nextOpensAt === null ? m.lockers.windowClosedLine : m.lockers.windowClosedUntil({ time: view.nextOpensAt })
}

/** The signal headline: the time of the last signal, then its date and, online, the device errors. */
function Signal({ locker }: { readonly locker: LockerStatus }) {
  const i18n = useI18n()
  const t = i18n.m.lockers
  const headline = signalHeadline(locker, i18n)
  if (headline.kind === 'never') return <p className="ag-lk-card__signal ag-lk-card__never">{t.neverSignal}</p>
  const errors = locker.deviceErrors.length
  return (
    <div className="ag-lk-card__signal">
      <p className="ag-lk-card__big">
        <span className="ag-tnum">{headline.time}</span>
        <span className="ag-lk-card__unit">{t.lastSignalUnit}</span>
      </p>
      <p className="ag-lk-card__aside">
        <span className="ag-tnum">{headline.date}</span>
        {/* Device errors describe the current session only while the locker is online (DeviceErrors says why). */}
        {locker.connectionStatus === 'ONLINE' && <span>{errors === 0 ? t.noDeviceErrors : t.errorsTitle({ count: errors })}</span>}
      </p>
    </div>
  )
}

/**
 * The compartments as cards. While the locker is not ONLINE the server keeps the last heartbeat's values on them: a
 * compartment with an observation is then a memory (dashed), not a current fact; one never observed keeps its own state.
 */
function Compartments({ locker }: { readonly locker: LockerStatus }) {
  const i18n = useI18n()
  const t = i18n.m.lockers
  const placement = useCellPlacements()
  const noteId = useId()
  const lastKnown = (compartment: CompartmentStatus) => locker.connectionStatus !== 'ONLINE' && compartment.lastObservedAt !== null
  const anyLastKnown = locker.compartments.some(lastKnown)
  const observed = locker.compartments.map((compartment) => technicalInstantLabel(compartment.lastObservedAt, i18n))
  // One shared observation instant is written once, beside the count, as the board does; otherwise each card has its own.
  const first = observed[0] ?? null
  const shared = first !== null && observed.every((label) => label === first) ? first : null
  return (
    <>
      <div className="ag-lk-card__cellshead">
        <h3 className="ag-lk-card__cellstitle">{t.compartmentsTitle({ count: locker.compartments.length })}</h3>
        {(anyLastKnown || shared !== null) && (
          <p className="ag-lk-card__aside">
            {anyLastKnown && (
              <span className="ag-lk__lastknown" id={noteId}>
                {t.lastKnownShort}
              </span>
            )}
            {shared !== null && <span className="ag-tnum">{t.observedAt({ time: shared })}</span>}
          </p>
        )}
      </div>
      {locker.compartments.length === 0 ? (
        <p className="ag-lk-card__note">{t.noCompartments}</p>
      ) : (
        <ul
          className={locker.compartments.length === 1 ? 'ag-lk-cells ag-lk-cells--one' : 'ag-lk-cells'}
          aria-label={t.compartmentsCaption({ code: locker.code })}
          aria-describedby={anyLastKnown ? noteId : undefined}
        >
          {locker.compartments.map((compartment, index) => (
            <CompartmentCard
              key={compartment.id}
              locker={locker}
              compartment={compartment}
              lastKnown={lastKnown(compartment)}
              placement={placement(compartment.id)}
              observed={shared === null ? (observed[index] ?? null) : undefined}
            />
          ))}
        </ul>
      )}
    </>
  )
}

/**
 * A number that grows each time `signature` changes after the first render. Kept in state, as React recommends for
 * information from previous renders, so a re-render with the same values never replays the transition.
 */
function useChangeCount(signature: string): number {
  const [seen, setSeen] = useState({ signature, count: 0 })
  if (seen.signature === signature) return seen.count
  const next = { signature, count: seen.count + 1 }
  setSeen(next)
  return next.count
}

interface CompartmentCardProps {
  readonly locker: LockerStatus
  readonly compartment: CompartmentStatus
  readonly lastKnown: boolean
  readonly placement: PlacementLabel
  /** Its own observation instant, or undefined when the instant shared by every compartment is written above. */
  readonly observed: string | null | undefined
}

function CompartmentCard({ locker, compartment, lastKnown, placement, observed }: CompartmentCardProps) {
  const i18n = useI18n()
  const t = i18n.m.lockers
  const state = (view: StateView) => (lastKnown ? asLastKnown(view) : view)
  const link = state(linkState(compartment.connectionStatus, i18n))
  const door = state(doorState(compartment.doorState, i18n))
  const lock = state(lockState(compartment.lockState, i18n))
  const reader = state(readerState(compartment.rfidReaderStatus, i18n))
  const placementKey = placement.kind === 'known' ? `known:${placement.assetCode ?? ''}` : placement.kind
  // Cross-fade only on a real change of what the card says; never on the first render.
  const generation = useChangeCount(
    [
      compartment.enabled,
      compartment.connectionStatus,
      compartment.rfidReaderStatus,
      compartment.doorState,
      compartment.lockState,
      lastKnown,
      placementKey,
    ].join('|'),
  )
  return (
    <li className={['ag-lk-cell', lastKnown ? 'ag-lk-cell--stale' : '', compartment.enabled ? '' : 'ag-lk-cell--off'].filter(Boolean).join(' ')}>
      <div key={generation} className={generation > 0 ? 'ag-lk-cell__in ag-crossfade' : 'ag-lk-cell__in'}>
        <p className="ag-lk-cell__head">
          <span className="ag-lk-cell__code">{compartment.code}</span>
          {chipRole(link.tone) === null ? (
            <span className="ag-lk-cell__state">
              <span className="ag-sr-only">{t.colLink}</span>{' '}
              {link.label}
            </span>
          ) : (
            <StatusChip role={chipRole(link.tone) ?? 'neutral'} icon={link.icon}>
              <span className="ag-sr-only">{t.colLink}</span>{' '}
              {link.label}
            </StatusChip>
          )}
        </p>
        <CellLine view={door} icon="door" text={doorLine(compartment.doorState, i18n)} />
        <CellLine view={lock} icon="lock" text={lockLine(compartment.lockState, i18n)} />
        <p className="ag-lk-cell__meta">
          <span className="ag-sr-only">{i18n.m.overview.expectedAsset}</span>{' '}
          {placement.kind === 'pending' ? (
            <span className="ag-label ag-label--pending" aria-busy="true">
              <span className="ag-id" />
            </span>
          ) : placement.kind === 'unknown' ? (
            <span>{i18n.m.overview.placementUnknown}</span>
          ) : placement.assetCode === null ? (
            <span>{i18n.m.overview.noAsset}</span>
          ) : (
            <span className="ag-lk-mono">{placement.assetCode}</span>
          )}
          <span aria-hidden="true"> · </span>
          {chipRole(reader.tone) === null ? (
            <span>{readerLine(compartment.rfidReaderStatus, i18n)}</span>
          ) : (
            <StatusChip role={chipRole(reader.tone) ?? 'neutral'} icon={reader.icon}>
              {readerLine(compartment.rfidReaderStatus, i18n)}
            </StatusChip>
          )}
        </p>
        <p className="ag-lk-cell__meta">
          <span>{compartment.enabled ? t.cellEnabled : t.cellDisabled}</span>
          {observed !== undefined && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="ag-tnum">{observed === null ? t.noObservation : t.observedAt({ time: observed })}</span>
            </>
          )}
        </p>
      </div>
      {/* Offered whatever the shown state: the server refuses an offline locker or a busy one (09 §16.3). */}
      <div className="ag-lk-cell__act">
        <ManagerOpenAction
          lockerId={locker.lockerId}
          lockerCode={locker.code}
          compartmentId={compartment.id}
          compartmentCode={compartment.code}
          assetCode={placement.kind === 'known' ? placement.assetCode : undefined}
        />
      </div>
    </li>
  )
}

/** A door or lock line: plain words with its symbol; a status chip only when the state is an exception, never for a memory. */
function CellLine({ view, icon, text }: { readonly view: StateView; readonly icon: IconName; readonly text: string }) {
  const role = chipRole(view.tone)
  return (
    <p className="ag-lk-cell__ln">
      {role === null ? (
        <>
          <Icon name={icon} />
          <span>{text}</span>
        </>
      ) : (
        <StatusChip role={role} icon={view.icon}>
          {text}
        </StatusChip>
      )}
    </p>
  )
}

/**
 * Errors the hub reported in its current session (#29, 09 §8.6), in the server's order and as the server grouped them.
 * Read-only and informative: a reported error is not proof of an active fault, so nothing here changes the connection
 * chip, a compartment state, a readiness or an action. The connection state stays shown above, and is restated here
 * when the locker is not online.
 */
function DeviceErrors({ locker }: { readonly locker: LockerStatus }) {
  const { m } = useI18n()
  const t = m.lockers
  const titleId = useId()
  const errors = locker.deviceErrors
  const title = (
    <h3 className="ag-sec-title ag-lk__sec" id={titleId}>
      {t.errorsTitle({ count: errors.length })}
      <ReadOnlyMark />
    </h3>
  )
  // §3.6: with nothing to report, the section folds to its one-line title (« 0 erreur signalée ») and opens on demand.
  if (errors.length === 0)
    return (
      <details className="ag-lk-errs ag-lk-errs--none">
        <summary>{title}</summary>
        <p className="ag-help ag-lk-errs__intro">{t.errorsIntro}</p>
        {locker.connectionStatus !== 'ONLINE' && locker.lastSeenAt !== null && <p className="ag-lk-errs__offline">{t.errorsNotOnline}</p>}
        <p className="ag-lk-errs__empty">{locker.lastSeenAt === null ? t.errorsNoSignal : t.errorsNone}</p>
      </details>
    )
  return (
    <section className="ag-lk-errs" aria-labelledby={titleId}>
      {title}
      <p className="ag-help ag-lk-errs__intro">{t.errorsIntro}</p>
      {locker.connectionStatus !== 'ONLINE' && locker.lastSeenAt !== null && <p className="ag-lk-errs__offline">{t.errorsNotOnline}</p>}
      {errors.length === 0 ? (
        <p className="ag-lk-errs__empty">{locker.lastSeenAt === null ? t.errorsNoSignal : t.errorsNone}</p>
      ) : (
        <ul className="ag-lk-errs__list" aria-labelledby={titleId}>
          {errors.map((error) => (
            <DeviceErrorItem key={`${error.errorCode}|${error.compartmentId ?? ''}`} error={error} locker={locker} />
          ))}
        </ul>
      )}
      {errors.length >= DEVICE_ERRORS_LIMIT && <p className="ag-help ag-lk-errs__note">{t.errorsLimit({ max: DEVICE_ERRORS_LIMIT })}</p>}
    </section>
  )
}

function DeviceErrorItem({ error, locker }: { readonly error: DeviceError; readonly locker: LockerStatus }) {
  const i18n = useI18n()
  const t = i18n.m.lockers
  const chip = severityChip(error.severity, i18n)
  const label = errorCodeLabel(error.errorCode, i18n)
  const first = technicalInstantLabel(error.firstReceivedAt, i18n)
  const last = technicalInstantLabel(error.lastReceivedAt, i18n)
  return (
    <li className="ag-lk-err">
      <div className="ag-lk-err__head">
        <StatusChip role={chip.role} icon={chip.icon}>
          {chip.label}
        </StatusChip>
        <span className="ag-lk-err__title">{label ?? t.errorUnknownCode}</span>
      </div>
      <p className="ag-lk-err__meta">
        <code className="ag-lk-err__code">{error.errorCode}</code>
        <span aria-hidden="true"> · </span>
        <span>{errorPlace(error, locker, i18n)}</span>
        <span aria-hidden="true"> · </span>
        <span className="ag-tnum">{t.errorOccurrences({ count: error.occurrences })}</span>
      </p>
      {error.occurrences === 1 || first === last ? (
        <p className="ag-lk-err__times ag-tnum">{t.errorReceived({ time: last ?? '' })}</p>
      ) : (
        <p className="ag-lk-err__times ag-tnum">
          <span>{t.errorLastReceived({ time: last ?? '' })}</span>
          <span>{t.errorFirstReceived({ time: first ?? '' })}</span>
        </p>
      )}
    </li>
  )
}
