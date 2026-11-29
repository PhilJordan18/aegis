import { useEffect, useRef, useState } from 'react'
import { PAGE_HEADING_ID, PageHeading } from '../../app/PageHeading'
import { useI18n } from '../../i18n/useI18n'
import callouts from './tourCallouts.json'
import { anchorAt, FRAME_COUNT, frameFit, PART_IDS, tourState } from './tourTimeline'
import { useMediaQuery } from './useMediaQuery'

const ANCHORS = callouts.frames as unknown as readonly (readonly (readonly [number, number])[])[]
const CODES = callouts.codes
/** Values that are the same in every language (handoff: codes, units and protocols are not translated). */
const SPECS = ['300 × 340 × 260 mm', '12 V DC', 'EPC Gen2 UHF'] as const

const frameUrl = (index: number) => `${import.meta.env.BASE_URL}landing/tour/f_${String(index).padStart(3, '0')}.webp`

/** Splits `sentence` around the first `accent`, so one catalog sentence can carry one highlighted word. */
function accented(sentence: string, accent: string) {
  const at = sentence.indexOf(accent)
  if (at < 0) return sentence
  return (
    <>
      {sentence.slice(0, at)}
      <span className="lp-tour__accent">{accent}</span>
      {sentence.slice(at + accent.length)}
    </>
  )
}

/**
 * The hub tour (#261): a sticky stage over a tall section; scrolling through it plays the photoreal
 * Blender frames on a canvas and fades the copy in step. Scroll stays the visitor's: nothing moves on
 * its own. Every text stays in the document for assistive technology; only its opacity follows the
 * scroll. Frames load progressively, all of them only once the page is shown; with reduced data the
 * first frame stays alone.
 */
export function Tour({ followHref }: { readonly followHref: string }) {
  const { m } = useI18n()
  const t = m.landing.tour
  const reducedData = useMediaQuery('(prefers-reduced-data: reduce)')
  const [failed, setFailed] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const heroRef = useRef<HTMLDivElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const connectRef = useRef<HTMLElement>(null)
  const chapterRefs = useRef<(HTMLElement | null)[]>([])
  const railRef = useRef<HTMLOListElement>(null)
  const calloutRefs = useRef<(HTMLDivElement | null)[]>([])
  const finaleRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const section = sectionRef.current
    const canvas = canvasRef.current
    if (!section || !canvas) return
    const frames: (HTMLImageElement | null)[] = Array.from({ length: FRAME_COUNT }, () => null)
    let context: CanvasRenderingContext2D | null = null
    let drawn = -1
    let drawnY = Number.NaN
    let queued = 0
    let disposed = false

    const fade = (element: HTMLElement | null | undefined, value: number, rise = false) => {
      if (!element) return
      element.style.opacity = String(value)
      if (rise) element.style.translate = `0 ${(1 - value) * 18}px`
    }

    const nearestLoaded = (target: number) => {
      for (let distance = 0; distance < FRAME_COUNT; distance++) {
        for (const index of [target - distance, target + distance]) {
          if (frames[index]?.complete && frames[index]?.naturalWidth) return index
        }
      }
      return -1
    }

    const render = () => {
      queued = 0
      const rect = section.getBoundingClientRect()
      const travel = Math.max(1, rect.height - window.innerHeight)
      const state = tourState(-rect.top / travel)
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      const fit = frameFit(width, height, state.hero)

      fade(heroRef.current, state.hero)
      fade(stripRef.current, state.hero)
      fade(connectRef.current, state.connect, true)
      state.chapters.forEach((value, index) => fade(chapterRefs.current[index], value, true))
      fade(railRef.current, state.rail)
      railRef.current?.querySelectorAll('li').forEach((item, index) => item.classList.toggle('is-on', index === state.focus))
      fade(finaleRef.current, state.finale)
      finaleRef.current?.classList.toggle('is-shown', state.finale > 0.5)
      const anchors = ANCHORS[state.frame] ?? []
      state.callouts.forEach((value, index) => {
        const element = calloutRefs.current[index]
        const anchor = anchors[index]
        if (!element || !anchor) return
        element.style.opacity = String(value)
        if (value < 0.01) return
        const [x, y] = anchorAt(fit, anchor)
        element.style.transform = `translate(${x}px, ${y}px)`
      })

      if (!context) return
      const shown = nearestLoaded(state.frame)
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      const pixelWidth = Math.round(width * ratio)
      const pixelHeight = Math.round(height * ratio)
      const resized = canvas.width !== pixelWidth || canvas.height !== pixelHeight
      // The portrait fit moves with the hero opacity, so a new position redraws even the same frame.
      if (shown < 0 || (shown === drawn && !resized && fit.y === drawnY)) return
      if (resized) {
        canvas.width = pixelWidth
        canvas.height = pixelHeight
      }
      const image = frames[shown] as HTMLImageElement
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, width, height)
      context.drawImage(image, fit.x, fit.y, image.naturalWidth * fit.scale, image.naturalHeight * fit.scale)
      drawn = shown
      drawnY = fit.y
    }

    const schedule = () => {
      if (!queued) queued = requestAnimationFrame(render)
    }

    const load = (index: number) =>
      new Promise<void>((resolve) => {
        const image = new Image()
        image.decoding = 'async'
        image.onload = () => {
          frames[index] = image
          resolve()
          schedule()
        }
        image.onerror = () => resolve()
        image.src = frameUrl(index)
      })

    // The first frame decides whether the player starts: until it loads, nothing touches the canvas.
    const first = new Image()
    first.onload = async () => {
      if (disposed) return
      frames[0] = first
      context = canvas.getContext('2d')
      schedule()
      if (reducedData) return
      if (document.readyState !== 'complete') await new Promise((resolve) => window.addEventListener('load', resolve, { once: true }))
      // Every eighth frame first, so a fast scroll always finds a frame close by, then the rest.
      const order = [...Array.from({ length: FRAME_COUNT }, (_, i) => i).filter((i) => i % 8 === 0 && i > 0), ...Array.from({ length: FRAME_COUNT }, (_, i) => i).filter((i) => i % 8 !== 0)]
      let next = 0
      const worker = async () => {
        while (!disposed && next < order.length) await load(order[next++] as number)
      }
      await Promise.all(Array.from({ length: 6 }, worker))
    }
    first.onerror = () => {
      if (!disposed) setFailed(true)
    }
    first.src = frameUrl(0)

    render()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      disposed = true
      if (queued) cancelAnimationFrame(queued)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [reducedData])

  return (
    <section id="produit" ref={sectionRef} className="lp-tour" aria-labelledby={PAGE_HEADING_ID} tabIndex={-1}>
      <div className="lp-tour__stage">
        <canvas ref={canvasRef} className="lp-tour__canvas" hidden={failed} aria-hidden="true" />
        <div className="lp-tour__callouts" aria-hidden="true">
          {PART_IDS.map((id, index) => (
            <div
              key={id}
              className="lp-co"
              ref={(node) => {
                calloutRefs.current[index] = node
              }}
            >
              <i />
              <span>
                <b>{CODES[index]}</b>
                {t.callouts[id]}
              </span>
            </div>
          ))}
        </div>
        <div className="lp-wrap lp-tour__overlay">
          <div className="lp-tour__hero" ref={heroRef}>
            <PageHeading className="lp-tour__title">
              <span className="lp-tour__name">Aegis.</span> {accented(t.title, t.titleAccent)}
            </PageHeading>
            <p className="lp-tour__lede">{t.lede}</p>
          </div>
          <div className="lp-tour__specs" ref={stripRef}>
            {SPECS.map((spec) => (
              <span key={spec}>{spec}</span>
            ))}
            <span>{t.specNetwork}</span>
          </div>
          <article className="lp-tour__chapter" ref={connectRef}>
            <h2>{t.connect.title}</h2>
            <p>{t.connect.text}</p>
          </article>
          {PART_IDS.map((id, index) => (
            <article
              key={id}
              className="lp-tour__chapter"
              ref={(node) => {
                chapterRefs.current[index] = node
              }}
            >
              <h2>{t.chapters[id].title}</h2>
              <p>{t.chapters[id].text}</p>
            </article>
          ))}
          <ol className="lp-tour__rail" ref={railRef} aria-hidden="true">
            {PART_IDS.map((id, index) => (
              <li key={id}>
                {CODES[index]} {t.rail[id]}
              </li>
            ))}
          </ol>
          <div className="lp-tour__finale" ref={finaleRef}>
            <h2>{t.finaleTitle}</h2>
            <a className="ag-btn ag-btn--primary ag-btn--lg" href={followHref}>
              {t.finaleCta}
            </a>
          </div>
        </div>
        {failed && <p className="lp-tour__fallback">{t.fallback}</p>}
      </div>
    </section>
  )
}
