import { useRef, type CSSProperties } from 'react'
import { Link } from '../../app/Link'
import { useI18n } from '../../i18n/useI18n'
import { Icon } from '../../ui/Icon'
import { StatusChip } from '../../ui/StatusChip'
import { StaleNotice } from '../catalog/StaleNotice'
import { transactionTimes } from '../transactions/transactionPresentation'
import type { Tile } from './summaryBand'

interface SummaryBandProps {
  readonly tiles: readonly Tile[]
  /** Reads again what failed to refresh; the band's one stale notice offers it. */
  readonly onRetryStale: () => void
  readonly retrying: boolean
  /** Arrival order of the first tile; the others follow left to right. */
  readonly order: number
}

/**
 * Five linked tiles under the top of the page (contrat-web-manager §2.1 to §2.5, board V3 « Résumé »). Each tile is
 * one link: its text (label, value, detail, « Lecture incomplète », « Non actualisé ») is its accessible name; the
 * icon and the arrow are decoration.
 */
export function SummaryBand({ tiles, onRetryStale, retrying, order }: SummaryBandProps) {
  const i18n = useI18n()
  const { m } = i18n
  const t = m.overview
  const times = transactionTimes(i18n)
  const listRef = useRef<HTMLUListElement>(null)
  const stale = tiles.filter((tile) => tile.state === 'ready' && tile.stale)
  const oldestStale = stale.length === 0 ? null : Math.min(...stale.map((tile) => (tile.state === 'ready' ? tile.readAt : Infinity)))
  const loading = tiles.every((tile) => tile.state === 'pending')

  return (
    <div className="ag-band-wrap">
      <nav aria-label={t.band} aria-busy={loading || undefined}>
        <ul className="ag-band" ref={listRef}>
          {tiles.map((tile, index) => (
            <li key={tile.key} className="ag-band__item">
              <Link className={`ag-glass ag-tile ag-tile--${tile.state === 'ready' ? tile.role : tile.state === 'failed' ? 'unknown' : 'neutral'}`} to={tile.href}>
                <span className="ag-tile__top" aria-hidden="true">
                  <span className="ag-tile__ic">
                    <Icon name={tile.icon} />
                  </span>
                  <span className="ag-tile__go">
                    <Icon name="go" />
                  </span>
                </span>
                <span className="ag-tile__label">{tile.overline}</span>
                {tile.state === 'pending' ? (
                  <span className="ag-tile__body" aria-hidden="true">
                    <span className="ag-tile__value">
                      <span className="ag-sk ag-tile__skvalue" />
                    </span>
                    <span className="ag-sk ag-tile__skdetail" />
                  </span>
                ) : (
                  <span className="ag-tile__body ag-arrive" style={{ '--ag-i': order + index } as CSSProperties}>
                    {tile.state === 'failed' ? (
                      <>
                        <span className="ag-tile__value ag-tile__value--word">{tile.unavailable}</span>
                        <span className="ag-tile__detail">{t.tileReadError}</span>
                      </>
                    ) : (
                      <>
                        <span className={`ag-tile__value${tile.word ? ' ag-tile__value--word' : ''}${tile.zero ? ' ag-tile__value--zero' : ''}`}>{tile.value}</span>
                        {/* §8.7: a partial read replaces the detail line; the count never reads as complete. */}
                        {tile.partial ? (
                          <span className="ag-tile__detail ag-tile__detail--strong">{t.tilePartial}</span>
                        ) : tile.stale ? (
                          <span className="ag-tile__detail">
                            <StatusChip role="unknown" icon="status-clock">
                              {m.pageTools.notRefreshed}
                            </StatusChip>
                          </span>
                        ) : (
                          (tile.code !== undefined || tile.detail !== null) && (
                            <span className="ag-tile__detail">
                              {tile.code !== undefined && <span className="ag-tile__code">{tile.code}</span>}
                              {tile.code !== undefined && tile.detail !== null && ' · '}
                              {tile.detail}
                            </span>
                          )
                        )}
                      </>
                    )}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {loading && (
        <p className="ag-sr-only" role="status">
          {t.bandLoading}
        </p>
      )}
      {oldestStale !== null && (
        <div className="ag-band__stale">
          <StaleNotice evaluatedAt={times.readAt(oldestStale)} body={(time) => t.staleBody({ time })} retrying={retrying} onRetry={onRetryStale} returnFocus={() => listRef.current?.querySelector('a')?.focus()} />
        </div>
      )}
    </div>
  )
}
