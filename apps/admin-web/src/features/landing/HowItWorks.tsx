import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import type { HowScene, TagId } from './howScene'

const STEP_IDS = ['book', 'code', 'scan', 'command', 'sensors'] as const
/** Tags that read the same in every language (product and protocol names) live here, not in the catalogs. */
const FIXED: Partial<Record<TagId, string>> = { hub: 'Hub', https: 'HTTPS', mqtt: 'MQTT', rs485: 'RS-485' }
const LINKS: readonly TagId[] = ['https', 'mqtt', 'rs485', 'camera']
const TAGS: readonly TagId[] = ['phone', 'server', 'hub', 'cell', 'https', 'mqtt', 'rs485', 'camera']

/**
 * « How a checkout works » (#261): a sticky stage over a tall section; scrolling walks the five steps
 * while the 3D hub, cell, phone and server show which link carries what. three.js loads only when the
 * section comes near; without WebGL the steps still read on their own. Every step stays in the
 * document; only the active one is expanded.
 */
export function HowItWorks() {
  const { m } = useI18n()
  const t = m.landing.how
  const [step, setStep] = useState(0)
  const sectionRef = useRef<HTMLElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const tagRefs = useRef<(HTMLSpanElement | null)[]>([])
  const sceneRef = useRef<HowScene | null>(null)
  const sceneText = t.scene

  useEffect(() => {
    const section = sectionRef.current
    const canvas = canvasRef.current
    if (!section || !canvas) return
    let disposed = false
    let frame = 0
    let shown = 0
    let target = 0
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const progress = () => {
      const rect = section.getBoundingClientRect()
      target = Math.min(1, Math.max(0, -rect.top / Math.max(1, rect.height - window.innerHeight)))
      return rect.top < window.innerHeight && rect.bottom > 0
    }
    const tick = (time: number) => {
      frame = 0
      const scene = sceneRef.current
      const visible = progress()
      shown = reduce ? target : shown + (target - shown) * 0.1
      if (Math.abs(target - shown) < 1e-4) shown = target
      if (!scene || !visible) {
        setStep(Math.min(4, Math.floor(target * 5)))
        return
      }
      const result = scene.update(shown, time)
      setStep(result.step)
      TAGS.forEach((id, index) => {
        const element = tagRefs.current[index]
        const tag = result.tags[id]
        element!.style.opacity = String(tag.opacity)
        element!.style.transform = `translate(-50%, -50%) translate(${tag.x}px, ${tag.y}px)`
      })
      // Keep easing towards the scroll position, and let the server node turn while the section shows.
      frame = requestAnimationFrame(tick)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(tick)
    }

    // three.js is heavy: fetch it only when the section is about to scroll into view.
    if (typeof IntersectionObserver !== 'function') return () => undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || sceneRef.current) return
        observer.disconnect()
        import('./howScene')
          .then(({ createHowScene }) => {
            if (disposed) return
            const scene = createHowScene(canvas, sceneText)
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
    const onResize = () => {
      sceneRef.current?.resize()
      schedule()
    }
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', onResize)
    schedule()
    return () => {
      disposed = true
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', onResize)
      sceneRef.current?.dispose()
      sceneRef.current = null
    }
    // The scene's texts change through setText below, never by rebuilding the scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    sceneRef.current?.setText(sceneText)
  }, [sceneText])

  return (
    <section id="parcours" ref={sectionRef} className="lp-how" aria-labelledby="titre-parcours" tabIndex={-1}>
      <div className="lp-how__stage">
        <canvas ref={canvasRef} className="lp-how__canvas" aria-hidden="true" />
        <div className="lp-how__tags" aria-hidden="true">
          {TAGS.map((id, index) => (
            <span
              key={id}
              className={LINKS.includes(id) ? 'lp-tag lp-tag--link' : 'lp-tag'}
              ref={(node) => {
                tagRefs.current[index] = node
              }}
            >
              {FIXED[id] ?? t.tags[id as keyof typeof t.tags]}
            </span>
          ))}
        </div>
        <div className="lp-wrap lp-how__wrap">
          <div className="lp-how__copy">
            <h2 id="titre-parcours" className="lp-how__title">
              {t.title}
            </h2>
            <ol className="lp-how__steps">
              {STEP_IDS.map((id, index) => (
                <li key={id} className={index === step ? 'is-on' : undefined} aria-current={index === step ? 'step' : undefined}>
                  <h3>{t.steps[id].title}</h3>
                  <p>{t.steps[id].text}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  )
}
