import { useId, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Link } from '../../app/Link'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { StatusChip, type StatusRole } from '../../ui/StatusChip'
import { useRecompose } from '../display/useRecompose'
import {
  availabilityLabel,
  availabilityRole,
  calibrationLabel,
  diagnosticChip,
  diagnosticTone,
  evaluatedAtLabel,
  reasonLabel,
  serviceStateLabel,
} from './assetPresentation'
import { equipmentHref } from './equipmentHref'
import { CatalogAlert } from './CatalogAlert'
import { StaleNotice } from './StaleNotice'
import type { CatalogFailure } from './catalogFailure'
import { UNRECOGNIZED, type AdminAssetPage, type AdminAssetView } from './contract'

interface AssetListProps {
  readonly page: AdminAssetPage | undefined
  readonly selectedId: string | null
  readonly loading: boolean
  /** The shown page is the previous one, kept while the requested page loads. */
  readonly refreshing: boolean
  readonly failure: CatalogFailure | null
  /** Set when a refresh failed but a page is still shown. */
  readonly stale: boolean
  /** A refresh is running. */
  readonly retrying: boolean
  readonly onRetry: () => void
  readonly onSelect: (asset: AdminAssetView, event: MouseEvent<HTMLAnchorElement>) => void
  readonly onPage: (page: number) => void
  /** The active search, kept in each row's address; null when every unit is listed. */
  readonly search?: string | null
  /** Opens the new-unit form from the dashed tile after the units. */
  readonly onAdd?: () => void
}

export function AssetList({
  page,
  selectedId,
  loading,
  refreshing,
  failure,
  stale,
  retrying,
  onRetry,
  onSelect,
  onPage,
  search = null,
  onAdd,
}: AssetListProps) {
  const { m } = useI18n()
  const titleId = useId()
  const t = m.equipment
  const items = page?.items ?? []

  return (
    <section className="ag-fleet__units ag-list" aria-labelledby={titleId} aria-busy={loading || refreshing || undefined}>
      <div className="ag-fleet__head">
        {/* Focus target when a successful refresh removes the stale notice that had focus. */}
        <h2 className="ag-fleet__title" id={titleId} tabIndex={-1}>
          {page ? t.listTitle({ count: page.totalItems }) : t.unitsTab}
        </h2>
        <span className="ag-fleet__meta">{t.listMeta}</span>
      </div>

      {failure !== null && page === undefined && (
        <div className="ag-list__alerts">
          <CatalogAlert failure={failure} onRetry={onRetry} />
        </div>
      )}
      {stale && page !== undefined && (
        <StaleBanner page={page} retrying={retrying} onRetry={onRetry} returnFocus={() => document.getElementById(titleId)?.focus()} />
      )}

      {loading && <LoadingTiles />}

      {page !== undefined && items.length === 0 && (
        <div className="ag-card ag-fleet__empty ag-arrive">
          <p className="ag-list__empty-title">{search === null ? t.emptyTitle : t.searchEmptyTitle({ search })}</p>
          <p className="ag-list__empty-body">{search === null ? t.emptyBody : t.searchEmptyBody}</p>
        </div>
      )}

      {items.length > 0 && (
        <ul className="ag-fleet__grid">
          {items.map((asset, index) => (
            <TileItem key={asset.id} index={index}>
              <AssetTile asset={asset} selected={asset.id === selectedId} page={page?.page ?? 0} search={search} onSelect={onSelect} />
            </TileItem>
          ))}
          {onAdd !== undefined && (
            <TileItem index={items.length}>
              <button type="button" className="ag-tile ag-tile--add" onClick={onAdd}>
                <span className="ag-tile__ic" aria-hidden="true">
                  <Icon name="plus" />
                </span>
                <span className="ag-tile__name">{t.addTile}</span>
              </button>
            </TileItem>
          )}
        </ul>
      )}

      {page !== undefined && page.totalPages > 1 && <Pager page={page} onPage={onPage} />}
      {page !== undefined && items[0] !== undefined && <ListFoot asset={items[0]} />}
    </section>
  )
}

/** A tile fills in after the skeleton, in order, and recomposes as it scrolls into view. */
function TileItem({ index, children }: { readonly index: number; readonly children: ReactNode }) {
  const ref = useRecompose<HTMLLIElement>()
  return (
    <li ref={ref} className="ag-arrive" style={{ '--ag-i': index } as CSSProperties}>
      {children}
    </li>
  )
}

function AssetTile({
  asset,
  selected,
  page,
  search,
  onSelect,
}: {
  readonly asset: AdminAssetView
  readonly selected: boolean
  readonly page: number
  readonly search: string | null
  readonly onSelect: AssetListProps['onSelect']
}) {
  const i18n = useI18n()
  const t = i18n.m.equipment
  const reasons = asset.operationalDiagnostic.reasons
  const [first, ...others] = reasons
  const chip = diagnosticChip(asset, i18n)
  return (
    <Link
      className="ag-tile"
      to={equipmentHref({ page, assetId: asset.id, search })}
      aria-current={selected ? 'true' : undefined}
      onClick={(event) => onSelect(asset, event)}
    >
      <span className="ag-tile__top" aria-hidden="true">
        <span className="ag-tile__ic">
          <Icon name="box" />
        </span>
        <span className="ag-tile__go">
          <Icon name="go" />
        </span>
      </span>
      <span className="ag-tile__names">
        <span className="ag-tile__name">{asset.model.name}</span>
        <span className="ag-tile__code">{asset.assetCode}</span>
      </span>
      <span className="ag-tile__chips">
        <StatusChip role={availabilityRole(asset.availability)} icon="status-info">
          {availabilityLabel(asset.availability, i18n)}
        </StatusChip>
        {first === undefined ? (
          <StatusChip role={chip.role} icon={chip.icon}>
            {chip.label}
          </StatusChip>
        ) : (
          <StatusChip role={reasonRole(first)} icon={reasonRole(first) === 'unknown' ? 'status-clock' : 'status-blocked'}>
            {reasonLabel(first, asset, i18n)}
          </StatusChip>
        )}
        {others.length > 0 && <span className="ag-tile__more">{t.moreReasons({ count: others.length })}</span>}
        {asset.archivedAt !== null && (
          <StatusChip role="neutral" icon="status-info">
            {t.archived}
          </StatusChip>
        )}
      </span>
      <span className="ag-tile__facts">
        <span className="ag-tile__fact">
          {asset.placement ? t.tileCell({ cell: asset.placement.compartmentCode }) : t.tileNoPlacement} ·{' '}
          {t.tileCalibration({ calibration: calibrationLabel(asset, i18n) })}
        </span>
        {/* Not on the board: the presence and service state every row showed before V3 stay readable for each unit. */}
        <span className="ag-tile__fact">
          {t.tileState({
            presence: asset.presence === UNRECOGNIZED ? t.unrecognized : t.presenceInline[asset.presence],
            status: serviceStateLabel(asset.operationalStatus, i18n),
          })}
        </span>
      </span>
    </Link>
  )
}

/** The tone of one reason, as the diagnostic chip draws it: an unknown physical state is not a blocker. */
function reasonRole(reason: AdminAssetView['operationalDiagnostic']['reasons'][number]): StatusRole {
  return diagnosticTone([reason]) === 'unknown' ? 'unknown' : 'blocked'
}

function ListFoot({ asset }: { readonly asset: AdminAssetView }) {
  const i18n = useI18n()
  return <p className="ag-fleet__foot">{i18n.m.equipment.listFoot({ time: evaluatedAtLabel(asset, i18n) })}</p>
}

function Pager({ page, onPage }: { readonly page: AdminAssetPage; readonly onPage: (page: number) => void }) {
  const { m } = useI18n()
  const first = page.page <= 0
  const last = page.page >= page.totalPages - 1
  return (
    <nav className="ag-pager" aria-label={m.equipment.paginationLabel}>
      <Button variant="secondary" size="sm" inert={first} onClick={() => !first && onPage(page.page - 1)}>
        {m.equipment.previousPage}
      </Button>
      <span className="ag-pager__page">{m.equipment.pageOf({ page: page.page + 1, pages: page.totalPages })}</span>
      <Button variant="secondary" size="sm" inert={last} onClick={() => !last && onPage(page.page + 1)}>
        {m.equipment.nextPage}
      </Button>
    </nav>
  )
}

interface StaleBannerProps {
  readonly page: AdminAssetPage
  readonly retrying: boolean
  readonly onRetry: () => void
  readonly returnFocus: () => void
}

function StaleBanner({ page, retrying, onRetry, returnFocus }: StaleBannerProps) {
  const i18n = useI18n()
  const first = page.items[0]
  return (
    <div className="ag-list__alerts">
      <StaleNotice evaluatedAt={first ? evaluatedAtLabel(first, i18n) : null} retrying={retrying} onRetry={onRetry} returnFocus={returnFocus} />
    </div>
  )
}

function LoadingTiles() {
  return (
    <div className="ag-fleet__grid" aria-hidden="true">
      {[0, 1, 2, 3].map((tile) => (
        <div className="ag-card ag-tile-sk" key={tile}>
          <span className="ag-sk ag-sk--ic" />
          <span className="ag-sk ag-sk--name" />
          <span className="ag-sk ag-sk--code" />
          <span className="ag-sk ag-sk--chips" />
        </div>
      ))}
    </div>
  )
}
