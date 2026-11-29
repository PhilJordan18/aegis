import { useRef, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import type { SnapScene } from './snapScene'
import { PATTERN_IDS } from './snapPatterns'
import { useScrollScene } from './useScrollScene'

/**
 * « Snap it together » (#261): the hub on the wall, cells that lock onto any free side like Tetris pieces,
 * and one RJ45 cable per cell back to the hub. Scrolling walks five patterns over a sticky 3D stage; the
 * copy and the pattern list stay in the document, the active pattern is marked.
 */
export function SnapTogether() {
  const { m } = useI18n()
  const t = m.landing.snap
  const [pattern, setPattern] = useState(0)
  const sectionRef = useRef<HTMLElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const hubRef = useRef<HTMLSpanElement>(null)

  useScrollScene<SnapScene>(
    sectionRef,
    canvasRef,
    async (canvas) => (await import('./snapScene')).createSnapScene(canvas),
    (scene, progress) => {
      if (!scene) return setPattern(Math.min(PATTERN_IDS.length - 1, Math.floor(progress * PATTERN_IDS.length)))
      const result = scene.update(progress)
      setPattern(result.pattern)
      const place = (element: HTMLElement | null, x: number, y: number, opacity: number) => {
        if (!element) return
        element.style.opacity = String(opacity)
        element.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`
      }
      place(hubRef.current, result.hub.x, result.hub.y, 1)
    },
  )

  return (
    <section id="modules" ref={sectionRef} className="lp-how lp-snap" aria-labelledby="titre-modules" tabIndex={-1}>
      <div className="lp-how__stage">
        <canvas ref={canvasRef} className="lp-how__canvas" aria-hidden="true" />
        <div className="lp-how__tags" aria-hidden="true">
          <span className="lp-tag" ref={hubRef}>
            Hub
          </span>
        </div>
        <div className="lp-wrap lp-how__wrap">
          <div className="lp-how__copy">
            <h2 id="titre-modules" className="lp-how__title">
              {t.title}
            </h2>
            <p className="lp-snap__lead">{t.lead}</p>
            <ol className="lp-snap__patterns">
              {PATTERN_IDS.map((id, index) => (
                <li key={id} className={index === pattern ? 'is-on' : undefined} aria-current={index === pattern ? 'step' : undefined}>
                  {t.patterns[id]}
                </li>
              ))}
            </ol>
            <p className="lp-snap__note">{t.note}</p>
          </div>
        </div>
      </div>
    </section>
  )
}
