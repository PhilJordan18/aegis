import type { ReactNode } from 'react'
import type { I18n } from '../../i18n/useI18n'
import type { LabelIndex } from '../labels/labelIndex'
import { CellName } from '../labels/Labels'
import type { LoanView } from '../transactions/contract'

/* The parts of a row the blocks and the lead card of Today write the same way. */

/** The holder by name (§1.2); the identifier stays in the dossier's technical details. */
export function holderText(person: { readonly displayName: string } | null, { m }: I18n): string {
  return person === null ? m.reservations.holderUnnamed : person.displayName
}

export function assetName(asset: LoanView['asset']): ReactNode {
  return (
    <>
      {asset.model.name} <span className="ag-ov__code">{asset.assetCode}</span>
    </>
  )
}

/** « Cellule A1 » from the label index; its abbreviated identifier while the index loads or does not name it. */
export function cellPart(compartmentId: string | null, labels: LabelIndex, { m }: I18n): ReactNode {
  if (compartmentId === null) return m.anomalies.noCell
  const label = labels.compartment(compartmentId)
  return label.kind === 'known' ? m.overview.cellCode({ code: label.code }) : <CellName compartmentId={compartmentId} label={label} />
}
