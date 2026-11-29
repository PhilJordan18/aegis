import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import type { HowScene, TagId } from './howScene'
import { useScrollScene } from './useScrollScene'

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
  const sceneText = t.scene

  const sceneRef = useScrollScene<HowScene>(
    sectionRef,
    canvasRef,
    async (canvas) => (await import('./howScene')).createHowScene(canvas, sceneText),
    (scene, progress, time) => {
      if (!scene) return setStep(Math.min(4, Math.floor(progress * 5)))
      const result = scene.update(progress, time)
      setStep(result.step)
      TAGS.forEach((id, index) => {
        const element = tagRefs.current[index]
        const tag = result.tags[id]
        if (!element) return
        element.style.opacity = String(tag.opacity)
        element.style.transform = `translate(-50%, -50%) translate(${tag.x}px, ${tag.y}px)`
      })
    },
  )

  useEffect(() => {
    sceneRef.current?.setText(sceneText)
  }, [sceneRef, sceneText])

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
