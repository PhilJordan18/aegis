import { useId, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react'
import { useRecompose } from '../display/useRecompose'
import { Link } from '../../app/Link'
import { useI18n } from '../../i18n/useI18n'
import { DossierActions } from '../../ui/Callout'
import { StatusChip } from '../../ui/StatusChip'
import {
  accessLevelLabel,
  archivedDateLabel,
  availabilityLabel,
  availabilityRole,
  calibrationDueLabel,
  calibrationLabel,
  diagnosticChip,
  diagnosticTone,
  evaluatedAtLabel,
  hasUnrecognizedValue,
  LAB_TIME_ZONE,
  presenceLabel,
  reasonLabel,
  serviceStateLabel,
} from './assetPresentation'
import { auditHref, NO_FILTERS as NO_AUDIT_FILTERS } from '../audit/auditFilters'
import { ManagerOpenAction } from '../lockers/ManagerOpenDialog'
import { NO_FILTERS as NO_TRANSACTION_FILTERS, transactionHref } from '../transactions/transactionHref'
import { CatalogAlert } from './CatalogAlert'
import type { CatalogFailure } from './catalogFailure'
import type { AdminAssetView } from './contract'
import { StaleNotice } from './StaleNotice'

interface AssetDossierProps {
  readonly asset: AdminAssetView | undefined
  readonly loading: boolean
  readonly failure: CatalogFailure | null
  /** Set when a refresh failed but the previous unit is still shown. An initial failure is `failure`, not this. */
  readonly stale: boolean
  /** A refresh is running. */
  readonly retrying: boolean
  /** Focus target after a selection on a stacked layout: the scrolling group, labelled by the title. */
  readonly focusRef?: Ref<HTMLDivElement>
  readonly onRetry: () => void
  readonly onBack: () => void
  /** Edit and archive commands, shown under the title for a unit that is not archived. */
  readonly actions?: ReactNode
  /** Identifiers and placement (CAT-02 #26), below the facts. */
  readonly custody?: ReactNode
}

/**
 * Dossier of one unit (handoff §3.1); its settings change through `actions`, never in place. The reasons are the server's non-personal diagnostic
 * as sent: the page shows no readiness verdict, no « ready » and no invented presence or compartment.
 */
export function AssetDossier({ asset, loading, failure, stale, retrying, focusRef, onRetry, onBack, actions, custody }: AssetDossierProps) {
  const { m } = useI18n()
  const titleId = useId()
  const groupId = useId()
  const alertRef = useRef<HTMLDivElement>(null)
  const focusLost = useRef(false)
  const t = m.equipment
  const card = useRecompose<HTMLElement>()

  // The stale notice that had focus is gone. Its target exists only after this commit: the unit after a successful
  // refresh, or the refusal when the server answered 403 or 404, which replaces the unit (WCAG 2.4.3).
  useLayoutEffect(() => {
    if (!focusLost.current) return
    focusLost.current = false
    ;(asset === undefined ? alertRef.current : document.getElementById(groupId))?.focus()
  })

  if (asset === undefined) {
    return (
      <section className="ag-card ag-fleet-dossier ag-dossier" aria-label={t.selectedOverline} aria-busy={loading || undefined}>
        {failure !== null ? (
          <div className="ag-dossier__alert" ref={alertRef} tabIndex={-1}>
            <CatalogAlert failure={failure} onRetry={onRetry} onBack={onBack} />
          </div>
        ) : (
          <div className="ag-dossier-sk" aria-hidden="true">
            <span className="ag-sk ag-sk--line" />
            <span className="ag-sk ag-sk--title" />
            <span className="ag-sk ag-sk--line" />
            <span className="ag-sk ag-sk--block" />
          </div>
        )}
      </section>
    )
  }

  return (
    <section ref={card} className="ag-card ag-fleet-dossier ag-dossier" aria-labelledby={titleId}>
      {/* Focus target after a selection on a stacked layout; the card grows with its content and does not scroll on its own. */}
      <div id={groupId} className="ag-fleet-dossier__body ag-arrive" tabIndex={-1} role="group" aria-labelledby={titleId} ref={focusRef}>
        <DossierBody
          asset={asset}
          titleId={titleId}
          stale={stale}
          retrying={retrying}
          onRetry={onRetry}
          returnFocus={() => (focusLost.current = true)}
          actions={actions}
          custody={custody}
        />
      </div>
    </section>
  )
}

interface DossierBodyProps {
  readonly asset: AdminAssetView
  readonly titleId: string
  readonly stale: boolean
  readonly retrying: boolean
  readonly onRetry: () => void
  readonly returnFocus: () => void
  readonly actions?: ReactNode
  /** Identifiers and placement (CAT-02 #26), below the facts. */
  readonly custody?: ReactNode
}

function DossierBody({ asset, titleId, stale, retrying, onRetry, returnFocus, actions, custody }: DossierBodyProps) {
  const i18n = useI18n()
  const { m } = i18n
  const t = m.equipment
  const reasons = asset.operationalDiagnostic.reasons
  const chip = diagnosticChip(asset, i18n)
  const evaluated = evaluatedAtLabel(asset, i18n)
  const model = [asset.model.manufacturer, asset.model.modelNumber].filter((part) => part !== null && part !== '').join(' ')
  const archived = archivedDateLabel(asset, i18n)

  return (
    <>
      {stale && (
        <div className="ag-dossier__stale">
          <StaleNotice evaluatedAt={evaluated} retrying={retrying} onRetry={onRetry} returnFocus={returnFocus} />
        </div>
      )}
      <p className="ag-fleet-dossier__head">
        <span>{t.selectedOverline}</span>
        <span className="ag-tnum">{t.evaluatedAt({ time: evaluated })}</span>
      </p>
      <div className="ag-fleet-dossier__names">
        <h2 className="ag-fleet-dossier__title" id={titleId}>
          {asset.model.name}
          {/* The name stays « model · code » for assistive technologies; the code is written once, on the line below. */}
          {' '}
          <span className="ag-sr-only">· {asset.assetCode}</span>
        </h2>
        <p className="ag-fleet-dossier__sub ag-fleet-mono" aria-hidden="true">
          {asset.serialNumber
            ? t.codeWithSerial({
                code: asset.assetCode,
                serial: asset.serialNumber,
              })
            : asset.assetCode}
        </p>
        {model !== '' && <p className="ag-fleet-dossier__sub ag-fleet-dossier__sub--sm">{model}</p>}
        {archived !== null && <p className="ag-fleet-dossier__sub ag-fleet-dossier__sub--sm">{archived}</p>}
      </div>

      <div className="ag-fleet-dossier__block">
        <p className="ag-fleet-dossier__label">{t.blockersLabel}</p>
        <ul className="ag-fleet-dossier__chips" aria-label={chip.label}>
          {reasons.length === 0 ? (
            <li>
              <StatusChip role={chip.role} icon={chip.icon}>
                {chip.label}
              </StatusChip>
            </li>
          ) : (
            reasons.map((reason, index) => (
              <li key={`${reason}-${index}`}>
                <StatusChip
                  role={diagnosticTone([reason]) === 'unknown' ? 'unknown' : 'blocked'}
                  icon={diagnosticTone([reason]) === 'unknown' ? 'status-clock' : 'status-blocked'}
                >
                  {reasonLabel(reason, asset, i18n)}
                </StatusChip>
              </li>
            ))
          )}
        </ul>
        {reasons.includes('UNKNOWN_PHYSICAL_STATE') && <p className="ag-fleet-dossier__note ag-fleet-dossier__note--unknown">{t.unknownNote}</p>}
        {hasUnrecognizedValue(asset) && <p className="ag-fleet-dossier__note ag-fleet-dossier__note--unknown">{t.unrecognizedNote}</p>}
        <p className="ag-fleet-dossier__note">{t.diagnosticNote({ time: evaluated })}</p>
      </div>

      <hr className="ag-sep" />
      <dl className="ag-kv">
        <dt>{t.factAvailability}</dt>
        <dd>
          <StatusChip role={availabilityRole(asset.availability)} icon="status-info">
            {availabilityLabel(asset.availability, i18n)}
          </StatusChip>
        </dd>
        <dt>{t.settingServiceState}</dt>
        <dd>{serviceStateLabel(asset.operationalStatus, i18n)}</dd>
        <dt>{t.factCalibration}</dt>
        <dd className={asset.calibration.status === 'EXPIRED' ? 'ag-kv__blocked' : undefined}>{calibrationLabel(asset, i18n)}</dd>
        <dt>{t.settingAccessLevel}</dt>
        <dd>{accessLevelLabel(asset.requiredAccessLevel, i18n)}</dd>
        <dt>{t.factPlacement}</dt>
        <dd>
          <span className="ag-fleet-mono">{asset.placement ? `${asset.placement.lockerCode} · ${asset.placement.compartmentCode}` : t.noPlacement}</span>
          {asset.placement !== null && asset.archivedAt === null && (
            <span className="ag-kv__help">
              <ManagerOpenAction
                lockerId={asset.placement.lockerId}
                lockerCode={asset.placement.lockerCode}
                compartmentId={asset.placement.compartmentId}
                compartmentCode={asset.placement.compartmentCode}
                assetCode={asset.assetCode}
              />
            </span>
          )}
        </dd>
        <dt>{t.factPresence}</dt>
        <dd>
          {presenceLabel(asset.presence, i18n)}
          {asset.presence === 'UNKNOWN' && <span className="ag-kv__help">{t.presenceUnknownHelp}</span>}
        </dd>
        <dt>{t.factSerialNumber}</dt>
        <dd className={asset.serialNumber ? 'ag-fleet-mono' : undefined}>{asset.serialNumber ?? t.notProvided}</dd>
        <dt>{t.settingCalibrationRequired}</dt>
        <dd>{asset.calibration.required ? t.yes : t.no}</dd>
        <dt>{t.settingCalibrationDue}</dt>
        <dd className="ag-tnum">
          {calibrationDueLabel(asset, i18n)}
          {asset.calibration.dueAt !== null && <span className="ag-kv__help">{t.zoneNote({ zone: LAB_TIME_ZONE })}</span>}
        </dd>
      </dl>
      {asset.archivedAt !== null ? (
        <p className="ag-fleet-dossier__note">{m.catalogEdit.archivedAssetNote}</p>
      ) : (
        actions !== undefined && <DossierActions label={m.catalogEdit.assetActions}>{actions}</DossierActions>
      )}

      <div className="ag-fleet-dossier__more">
        <hr className="ag-sep" />
        <History asset={asset} titleId={titleId} />
        {custody}
      </div>
    </>
  )
}

function History({ asset, titleId }: { readonly asset: AdminAssetView; readonly titleId: string }) {
  const t = useI18n().m.equipment
  return (
    <section className="ag-eq-history" aria-labelledby={`${titleId}-history`}>
      <h3 className="ag-sec-title" id={`${titleId}-history`}>
        {t.historyTitle}
      </h3>
      <ul className="ag-eq-history__links">
        <li>
          <Link
            className="ag-link"
            to={transactionHref({
              view: 'loans',
              filters: { ...NO_TRANSACTION_FILTERS, assetId: asset.id },
            })}
          >
            {t.historyLoans}
          </Link>
        </li>
        <li>
          <Link
            className="ag-link"
            to={transactionHref({
              view: 'reservations',
              filters: { ...NO_TRANSACTION_FILTERS, assetId: asset.id },
            })}
          >
            {t.historyReservations}
          </Link>
        </li>
        <li>
          <Link
            className="ag-link"
            to={transactionHref({
              view: 'operations',
              filters: { ...NO_TRANSACTION_FILTERS, assetId: asset.id },
            })}
          >
            {t.historyOperations}
          </Link>
        </li>
        <li>
          <Link
            className="ag-link"
            to={auditHref({
              ...NO_AUDIT_FILTERS,
              subjectType: 'ASSET',
              subjectId: asset.id,
            })}
          >
            {t.historyAudit}
          </Link>
        </li>
      </ul>
      <p className="ag-help">{t.historyAuditNote}</p>
    </section>
  )
}
