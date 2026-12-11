import { createContext, useContext, useSyncExternalStore } from 'react'
import { DEFAULT_DISPLAY, type DisplayController, type DisplayPreferences } from './display'

export const DisplayContext = createContext<DisplayController | null>(null)

const noop = () => () => {}
const fallback = () => DEFAULT_DISPLAY

/** Without a provider (unit tests of a page), the defaults apply and nothing is stored. */
export function useDisplay(): DisplayPreferences & { set: DisplayController['set'] } {
  const controller = useContext(DisplayContext)
  const snapshot = useSyncExternalStore(controller?.subscribe ?? noop, controller?.getSnapshot ?? fallback)
  return { ...snapshot, set: controller?.set ?? (() => {}) }
}
