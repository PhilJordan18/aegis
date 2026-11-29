import { useEffect, useRef, type RefObject } from 'react'

interface Scene {
  resize(): void
  dispose(): void
}

/**
 * Drives a three.js scene from the scroll position of a tall `section` with a sticky stage: the scene
 * module loads only when the section comes near (three.js stays out of the main bundle), then `frame`
 * gets the eased progress (0 to 1) on every animation frame while the section is on screen. Before the
 * scene loads, or without WebGL, `frame` still gets the progress with `scene` null, so the copy follows.
 */
export function useScrollScene<S extends Scene>(
  sectionRef: RefObject<HTMLElement | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  load: (canvas: HTMLCanvasElement) => Promise<S>,
  frame: (scene: S | null, progress: number, time: number) => void,
) {
  const sceneRef = useRef<S | null>(null)
  // The latest callbacks, so the effect runs once and never rebuilds the scene.
  const calls = useRef({ load, frame })
  useEffect(() => {
    calls.current = { load, frame }
  })

  useEffect(() => {
    const section = sectionRef.current
    const canvas = canvasRef.current
    if (!section || !canvas) return
    let disposed = false
    let raf = 0
    let shown = 0
    let target = 0
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const tick = (time: number) => {
      raf = 0
      const rect = section.getBoundingClientRect()
      target = Math.min(1, Math.max(0, -rect.top / Math.max(1, rect.height - window.innerHeight)))
      shown = reduce ? target : shown + (target - shown) * 0.1
      if (Math.abs(target - shown) < 1e-4) shown = target
      calls.current.frame(sceneRef.current, shown, time)
      // Keep easing towards the scroll position while the section is on screen.
      if (sceneRef.current && rect.top < window.innerHeight && rect.bottom > 0) raf = requestAnimationFrame(tick)
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(tick)
    }
    const onResize = () => {
      sceneRef.current?.resize()
      schedule()
    }

    let observer: IntersectionObserver | undefined
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting || sceneRef.current) return
          observer?.disconnect()
          calls.current
            .load(canvas)
            .then((scene) => {
              if (disposed) return scene.dispose()
              sceneRef.current = scene
              scene.resize()
              schedule()
            })
            .catch(() => {
              canvas.hidden = true
            })
        },
        { rootMargin: '100% 0px' },
      )
      observer.observe(section)
    }
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', onResize)
    schedule()
    return () => {
      disposed = true
      observer?.disconnect()
      if (raf) cancelAnimationFrame(raf)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', onResize)
      sceneRef.current?.dispose()
      sceneRef.current = null
    }
  }, [sectionRef, canvasRef])

  return sceneRef
}
