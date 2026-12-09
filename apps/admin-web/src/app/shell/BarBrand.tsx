import markDark from '../../assets/brand/aegis-core-mark-dark.svg'
import markLight from '../../assets/brand/aegis-core-mark.svg'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../Link'
import { TODAY_PATH } from './navigation'
import '../../ui/brand.css'

/**
 * The logo of the Manager bar (#266): symbol and « aegis », leading to Today, never to the public landing page.
 * The landing page is one line of the account panel, in a new tab.
 */
export function BarBrand() {
  const { m } = useI18n()
  return (
    <Link className="ag-brand ag-bar__brand" to={TODAY_PATH} aria-label={m.bar.homeLabel}>
      <span className="ag-brand__mark" aria-hidden="true">
        <img className="ag-brand__img ag-brand__img--light" src={markLight} alt="" width="64" height="64" />
        <img className="ag-brand__img ag-brand__img--dark" src={markDark} alt="" width="64" height="64" />
      </span>
      <span className="ag-brand__word">aegis</span>
    </Link>
  )
}
