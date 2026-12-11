import { useEffect, useRef } from 'react'

/**
 * Scroll recomposition (#266): the element recomposes each time it enters the scroll viewport. It is armed only
 * here, so without IntersectionObserver, or before this effect runs, the content is plainly visible. Whether it
 * actually moves is decided in CSS (Display panel, reduced motion), never here.
 */
export function useRecompose<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    element.classList.add('ag-recompose')
    element.setAttribute('data-armed', '')
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) entry.target.toggleAttribute('data-in', entry.isIntersecting)
      },
      { threshold: 0.12 },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
      element.removeAttribute('data-armed')
      element.removeAttribute('data-in')
    }
  }, [])
  return ref
}
