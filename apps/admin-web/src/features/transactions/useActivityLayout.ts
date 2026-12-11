import { useMediaQuery } from '../landing/useMediaQuery'
import type { RecordsLayout } from '../pageTools/useRecordsLayout'

/**
 * #266 decisions (9 Dec. 2026, V3Tableaux and V3Prets_1024): the long lists of Activité are glass tables with every
 * column from 1024 px, the dossier stacked under the list below 1280 px; card rows below 1024 px. Where `matchMedia`
 * is missing (unit tests) the full table is shown.
 */
export function useActivityLayout(): RecordsLayout {
  return useMediaQuery('(max-width: 1023px)') ? 'cards' : 'wide'
}
