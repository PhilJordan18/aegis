import markDark from '../../assets/brand/aegis-core-mark-dark.svg'
import { useI18n } from '../../i18n/useI18n'

/** Codes and times of the sample are data, not words: they are not translated. */
const LOCKER = 'AEGIS-DEMO-01'
const READ_AT = '12:05'
const SIDEBAR = ['overview', 'equipment', 'reservationsLoans', 'lockers', 'anomalies', 'audit'] as const
const CELLS = [
  { code: 'A1', asset: 'AEG-DEMO-004' },
  { code: 'A2', asset: 'AEG-DEMO-002' },
] as const

/**
 * Aegis Manager in a browser frame (its Overview, simplified, with the real screen's own words) and the
 * Aegis app in a phone, both drawn in HTML with sample data and labelled as such. One figure for
 * assistive technology: the caption says what it shows.
 */
export function AppPreview() {
  const { m } = useI18n()
  const t = m.landing.app
  const o = m.overview
  const tiles = [
    { label: o.anomalies, value: o.tileNone, tone: 'none' },
    { label: o.loans, value: '1', tone: 'warn' },
    { label: o.tileLocker({ code: LOCKER }), value: m.lockers.connection.ONLINE, tone: 'ok' },
  ] as const
  return (
    <figure className="lp-duo">
      <div className="lp-browser" aria-hidden="true">
        <div className="lp-browser__bar">
          <i />
          <i />
          <i />
          <span>Aegis Manager</span>
        </div>
        <div className="lp-browser__body">
          <div className="lp-browser__side">
            <div className="lp-browser__brand">
              <img src={markDark} alt="" width="20" height="20" />
              <b>aegis</b>
              <span>Manager</span>
            </div>
            <ul>
              {SIDEBAR.map((id) => (
                <li key={id} className={id === 'overview' ? 'is-on' : undefined}>
                  {m.shell.sections[id]}
                  {id === 'reservationsLoans' && <span className="lp-badge">1</span>}
                </li>
              ))}
            </ul>
            <div className="lp-browser__user">
              <span className="lp-browser__avatar">AD</span>
              <div>
                <b>Administrateur Démo</b>
                <span>{m.shell.administratorRole}</span>
              </div>
            </div>
          </div>
          <div className="lp-browser__main">
            <div className="lp-browser__head">
              <div>
                <h3>{o.heading}</h3>
                <p>{o.lead}</p>
              </div>
              <span className="lp-browser__refresh">{o.refresh}</span>
            </div>
            <div className="lp-tiles">
              {tiles.map((tile) => (
                <div key={tile.label} className={`lp-tile lp-tile--${tile.tone}`}>
                  <span className="lp-tile__label">{tile.label}</span>
                  <b>{tile.value}</b>
                </div>
              ))}
            </div>
            <div className="lp-locker">
              <div className="lp-browser__head">
                <h4>
                  {LOCKER} <span className="lp-chip">{m.lockers.connection.ONLINE}</span>
                </h4>
              </div>
              <table className="lp-events">
                <thead>
                  <tr>
                    <th>{o.cell}</th>
                    <th>{o.door}</th>
                    <th>{o.lock}</th>
                    <th>{o.expectedAsset}</th>
                  </tr>
                </thead>
                <tbody>
                  {CELLS.map((cell) => (
                    <tr key={cell.code}>
                      <td>{cell.code}</td>
                      <td>{m.lockers.door.CLOSED}</td>
                      <td>{m.lockers.lock.LOCKED}</td>
                      <td>{cell.asset}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="lp-dim">{m.lockers.evaluatedNote({ time: READ_AT })}</p>
            </div>
          </div>
        </div>
      </div>
      <div className="lp-phone" aria-hidden="true">
        <div className="lp-phone__screen">
          <div className="lp-phone__bar">
            <span>9:41</span>
            <span className="lp-phone__notch" />
            <span>5G</span>
          </div>
          <div className="lp-phone__title">
            <b>{t.phoneTitle}</b>
            <span className="lp-dim">{t.phoneSubtitle({ locker: LOCKER })}</span>
          </div>
          <div className="lp-phone__row is-selected">
            <div>
              <b>{t.meterA1}</b>
              <span>{t.phoneMeterA1}</span>
            </div>
            <span className="lp-st lp-st--ok">{t.ready}</span>
          </div>
          <div className="lp-phone__row">
            <div>
              <b>{t.meterA2}</b>
              <span>{t.phoneMeterA2}</span>
            </div>
            <span className="lp-st lp-st--block">{t.blocked}</span>
          </div>
          <div className="lp-phone__sheet">
            <div className="lp-phone__until">
              <span>{t.reserveUntil}</span>
              <b>{t.reserveTime}</b>
            </div>
            <div className="lp-phone__button">{t.reserveButton}</div>
            <p>{t.reserveNote}</p>
          </div>
        </div>
      </div>
      <figcaption className="lp-duo__caption">{t.caption}</figcaption>
    </figure>
  )
}
