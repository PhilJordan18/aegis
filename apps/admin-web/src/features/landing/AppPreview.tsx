import { useI18n } from '../../i18n/useI18n'

/** Codes and times of the sample are data, not words: they are not translated. */
const LOCKER = 'AEGIS-DEMO-01'
const EVENTS = [
  { time: '14:03', key: 'loanStarted' },
  { time: '14:02', key: 'doorClosed' },
  { time: '14:01', key: 'toolRemoved' },
  { time: '14:01', key: 'unlockAuthorized' },
  { time: '14:00', key: 'qrScanned' },
] as const
const SIDEBAR = ['overview', 'lockers', 'assets', 'loans', 'events'] as const

/**
 * Aegis Manager in a browser frame and the Aegis app in a phone, both drawn in HTML with sample data
 * and labelled as such. One figure for assistive technology: the caption says what it shows.
 */
export function AppPreview() {
  const { m } = useI18n()
  const t = m.landing.app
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
          <ul className="lp-browser__side">
            {SIDEBAR.map((id) => (
              <li key={id} className={id === 'lockers' ? 'is-on' : undefined}>
                {t.sidebar[id]}
              </li>
            ))}
          </ul>
          <div className="lp-browser__main">
            <div className="lp-browser__head">
              <h3>{LOCKER}</h3>
              <span className="lp-chip">{t.online}</span>
            </div>
            <div className="lp-cells">
              <div className="lp-cell">
                <span className="lp-dim">{t.cellA1}</span>
                <b>{t.meterA1}</b>
                <span className="lp-st lp-st--ok">{t.ready}</span>
                <span className="lp-dim">{t.doorClosed}</span>
              </div>
              <div className="lp-cell">
                <span className="lp-dim">{t.cellA2}</span>
                <b>{t.meterA2}</b>
                <span className="lp-st lp-st--block">{t.blocked}</span>
                <span className="lp-dim">CALIBRATION_EXPIRED</span>
              </div>
            </div>
            <h4>{t.eventsTitle}</h4>
            <table className="lp-events">
              <tbody>
                {EVENTS.map(({ time, key }) => (
                  <tr key={key}>
                    <td>{time}</td>
                    <td>{t.events[key]}</td>
                    <td>A1</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
