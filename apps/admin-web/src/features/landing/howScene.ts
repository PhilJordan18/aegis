import * as THREE from 'three'
import { at, buildCell, buildHub, clamp, createStage, LIGHT, materials, MODULE, rbox, smooth, std, V } from './sceneKit'

/**
 * « How a checkout works » in 3D: the hub, cell A1, the phone and the server, with the packets of each
 * step travelling their link. Ported from the three.js prototype (landing/aegis-landing.html); `update`
 * takes the section's scroll progress q (0 to 1, five steps). Loaded on demand by HowItWorks, so three.js
 * stays out of the main bundle.
 */

/** Texts drawn into the scene's screens; the tags are HTML, positioned from `update`. */
export interface HowSceneText {
  readonly idle: string
  readonly cell: string
  readonly scan1: string
  readonly scan2: string
  readonly valid: string
  readonly ready: string
  readonly readySub: string
  readonly phoneTitle: string
  readonly phoneMeter: string
  readonly phoneReady: string
  readonly phoneReserve: string
  readonly phoneScan: string
  readonly phoneWait: string
  readonly phoneOpen: string
  readonly phoneLoan: string
  readonly phoneLoanSub: string
}

export const TAG_IDS = ['phone', 'server', 'hub', 'cell', 'https', 'mqtt', 'rs485', 'camera'] as const
export type TagId = (typeof TAG_IDS)[number]
const LINK_TAGS: readonly TagId[] = ['https', 'mqtt', 'rs485', 'camera']

export interface HowScene {
  /** Active step (0 to 4) for progress `q`, and every tag's place on the canvas in CSS pixels. */
  update(q: number, time: number): { step: number; tags: Record<TagId, { x: number; y: number; opacity: number }> }
  resize(): void
  setText(text: HowSceneText): void
  dispose(): void
}

/** The checkout QR (a fixed pseudo-random pattern) at (ox, oy), module size `s`, with its quiet zone. */
function drawQr(x: CanvasRenderingContext2D, ox: number, oy: number, s: number) {
  const n = 25
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  x.fillStyle = '#F1F5FC'
  x.fillRect(ox - s, oy - s, (n + 2) * s, (n + 2) * s)
  x.fillStyle = '#070C13'
  const finder = (fx: number, fy: number) => {
    x.fillRect(ox + fx * s, oy + fy * s, 7 * s, 7 * s)
    x.fillStyle = '#F1F5FC'
    x.fillRect(ox + (fx + 1) * s, oy + (fy + 1) * s, 5 * s, 5 * s)
    x.fillStyle = '#070C13'
    x.fillRect(ox + (fx + 2) * s, oy + (fy + 2) * s, 3 * s, 3 * s)
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const inFinder = (i < 8 && j < 8) || (i > n - 9 && j < 8) || (i < 8 && j > n - 9)
      if (!inFinder && rnd() > 0.52) x.fillRect(ox + i * s, oy + j * s, s, s)
    }
  finder(0, 0)
  finder(n - 7, 0)
  finder(0, n - 7)
}

/** Hub screen: QR code, ready check or standby, drawn on a canvas. */
function screenCanvas(mode: 'idle' | 'qr' | 'ready', t: HowSceneText) {
  const W = 320
  const H = 480
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const x = c.getContext('2d') as CanvasRenderingContext2D
  x.fillStyle = '#070C13'
  x.fillRect(0, 0, W, H)
  x.font = '500 13px "Geist Mono Variable", ui-monospace, monospace'
  x.fillStyle = '#8CAEFF'
  x.fillText(t.cell, 22, 38)
  if (mode === 'idle') {
    x.fillStyle = '#ABB9CD'
    x.fillText(t.idle, 22, 444)
  } else if (mode === 'qr') {
    drawQr(x, (W - 25 * 9) / 2, 78, 9)
    x.fillStyle = '#F1F5FC'
    x.font = '700 30px "Geist Variable", system-ui, sans-serif'
    x.fillText(t.scan1, 22, 372)
    x.fillText(t.scan2, 22, 408)
    x.fillStyle = '#ABB9CD'
    x.font = '13px "Geist Mono Variable", ui-monospace, monospace'
    x.fillText(t.valid, 22, 444)
  } else {
    x.fillStyle = '#6FDCA4'
    x.beginPath()
    x.arc(160, 200, 52, 0, 7)
    x.fill()
    x.strokeStyle = '#070C13'
    x.lineWidth = 10
    x.lineCap = 'round'
    x.beginPath()
    x.moveTo(135, 201)
    x.lineTo(153, 219)
    x.lineTo(187, 182)
    x.stroke()
    x.fillStyle = '#F1F5FC'
    x.font = '700 32px "Geist Variable", system-ui, sans-serif'
    x.textAlign = 'center'
    x.fillText(t.ready, 160, 320)
    x.fillStyle = '#ABB9CD'
    x.font = '12px "Geist Mono Variable", ui-monospace, monospace'
    x.fillText(t.readySub, 160, 350)
  }
  return c
}

type PhoneMode = 'book' | 'scan' | 'wait' | 'open' | 'loan'
const PHONE_MODES: readonly PhoneMode[] = ['book', 'scan', 'wait', 'open', 'loan']

/** Phone screen of the Aegis app at each step. */
function phoneCanvas(mode: PhoneMode, t: HowSceneText, line = 0.5) {
  const c = document.createElement('canvas')
  c.width = 300
  c.height = 600
  const x = c.getContext('2d') as CanvasRenderingContext2D
  const sans = (weight: number, size: number) => `${weight} ${size}px "Geist Variable", system-ui, sans-serif`
  x.fillStyle = '#070C13'
  x.fillRect(0, 0, 300, 600)
  x.fillStyle = '#ABB9CD'
  x.font = sans(600, 15)
  x.fillText('9:41', 26, 40)
  x.fillStyle = '#F1F5FC'
  x.font = sans(700, 30)
  x.fillText(t.phoneTitle, 24, 104)
  if (mode === 'book') {
    x.fillStyle = '#0D1520'
    x.strokeStyle = '#8CAEFF'
    x.lineWidth = 2
    x.beginPath()
    x.roundRect(20, 130, 260, 80, 16)
    x.fill()
    x.stroke()
    x.fillStyle = '#F1F5FC'
    x.font = sans(600, 18)
    x.fillText(t.phoneMeter, 38, 166)
    x.font = sans(600, 15)
    const w = x.measureText(t.phoneReady).width + 30
    x.fillStyle = '#6FDCA422'
    x.beginPath()
    x.roundRect(260 - w, 150, w, 30, 15)
    x.fill()
    x.fillStyle = '#6FDCA4'
    x.fillText(t.phoneReady, 275 - w, 170)
    x.fillStyle = '#315EE8'
    x.beginPath()
    x.roundRect(20, 500, 260, 56, 14)
    x.fill()
    x.fillStyle = '#FFFFFF'
    x.font = sans(600, 18)
    x.textAlign = 'center'
    x.fillText(t.phoneReserve, 150, 534)
  } else if (mode === 'scan') {
    // The camera view: the hub's QR fills the frame, and the scan line sweeps it.
    x.fillStyle = '#101826'
    x.fillRect(0, 130, 300, 280)
    drawQr(x, 75, 205, 6)
    x.fillStyle = '#64D8EB'
    x.fillRect(62, 192 + 176 * line, 176, 3)
    x.strokeStyle = '#8CAEFF'
    x.lineWidth = 5
    const corner = (px: number, py: number, dx: number, dy: number) => {
      x.beginPath()
      x.moveTo(px, py + dy * 34)
      x.lineTo(px, py)
      x.lineTo(px + dx * 34, py)
      x.stroke()
    }
    corner(60, 190, 1, 1)
    corner(240, 190, -1, 1)
    corner(60, 370, 1, -1)
    corner(240, 370, -1, -1)
    x.fillStyle = '#F1F5FC'
    x.font = sans(600, 20)
    x.textAlign = 'center'
    x.fillText(t.phoneScan, 150, 430)
  } else {
    x.fillStyle = mode === 'loan' ? '#6FDCA4' : '#8CAEFF'
    x.beginPath()
    x.arc(150, 260, 54, 0, 7)
    x.fill()
    x.strokeStyle = '#070C13'
    x.lineWidth = 10
    x.lineCap = 'round'
    x.beginPath()
    if (mode === 'wait') x.arc(150, 260, 26, 0.3, 5.2)
    else {
      x.moveTo(124, 262)
      x.lineTo(143, 281)
      x.lineTo(178, 243)
    }
    x.stroke()
    x.fillStyle = '#F1F5FC'
    x.font = sans(700, 24)
    x.textAlign = 'center'
    x.fillText(mode === 'wait' ? t.phoneWait : mode === 'open' ? t.phoneOpen : t.phoneLoan, 150, 370)
    if (mode === 'loan') {
      x.fillStyle = '#ABB9CD'
      x.font = sans(400, 15)
      x.fillText(t.phoneLoanSub, 150, 400)
    }
  }
  return c
}

/** Builds the scene on `canvas`; throws when WebGL is unavailable, so the caller can keep the steps alone. */
export function createHowScene(canvas: HTMLCanvasElement, text: HowSceneText): HowScene {
  const stage = createStage(canvas, 1.2)
  const { renderer, scene, camera } = stage
  const M = materials()
  const { HD, SX, SY } = MODULE

  const texture = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  }
  const screens = { idle: texture(screenCanvas('idle', text)), qr: texture(screenCanvas('qr', text)), ready: texture(screenCanvas('ready', text)) }
  let current = text
  const phones = Object.fromEntries(PHONE_MODES.map((mode) => [mode, texture(phoneCanvas(mode, text))])) as Record<PhoneMode, THREE.CanvasTexture>

  const { hub, glass } = buildHub(M, screens.idle)
  hub.position.x = -0.19
  scene.add(hub)
  // Cell A1: a hollow module, so the open door shows the compartment and the tool inside.
  const { cell, pivot } = buildCell(M)
  cell.position.x = 0.19
  scene.add(cell)
  const toolMat = std(0xe3b341, 0.1, 0.5)
  toolMat.transparent = true
  const tool = at(rbox(0.07, 0.13, 0.04, 0.008, toolMat), 0.19, -0.1, 0.02, scene)
  const cableMat = M.cable
  const link = new THREE.CatmullRomCurve3([new V(-0.05, -0.15, -0.09), new V(-0.02, -0.27, -0.04), new V(0.02, -0.27, -0.04), new V(0.05, -0.15, -0.09)])
  at(new THREE.Mesh(new THREE.TubeGeometry(link, 60, 0.0032, 8, false), cableMat), 0, 0, 0, scene)

  // Server: a quiet glowing node above the pair.
  const server = new THREE.Group()
  server.position.set(0, 0.5, -0.12)
  scene.add(server)
  server.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 1), new THREE.MeshStandardMaterial({ color: 0x0d1520, emissive: 0x315ee8, emissiveIntensity: 0.7, metalness: 0.4, roughness: 0.3, flatShading: true })))
  server.add(new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.0016, 8, 80), new THREE.MeshBasicMaterial({ color: 0x8caeff, transparent: true, opacity: 0.5 })))

  // Phone.
  const phone = new THREE.Group()
  phone.position.set(-0.6, 0.02, 0.28)
  phone.rotation.set(-0.05, 0.42, 0)
  scene.add(phone)
  at(rbox(0.074, 0.152, 0.009, 0.011, std(0x0b0f16, 0.8, 0.25)), 0, 0, 0, phone)
  const phoneScreen = new THREE.MeshBasicMaterial({ map: phones.book })
  at(new THREE.Mesh(new THREE.PlaneGeometry(0.068, 0.146), phoneScreen), 0, 0, 0.0047, phone)

  // Links and the packets that travel them.
  const L = {
    phoneSrv: new THREE.CatmullRomCurve3([new V(-0.6, 0.1, 0.28), new V(-0.42, 0.46, 0.12), new V(0, 0.5, -0.12)]),
    srvHub: new THREE.CatmullRomCurve3([new V(0, 0.5, -0.12), new V(-0.14, 0.38, -0.02), new V(-0.19, 0.18, 0.02)]),
    hubCell: link,
  }
  const arc = (curve: THREE.Curve<THREE.Vector3>) => {
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.0009, 6), new THREE.MeshBasicMaterial({ color: 0x8caeff, transparent: true, opacity: 0 }))
    scene.add(m)
    return m.material
  }
  const arcs = { phoneSrv: arc(L.phoneSrv), srvHub: arc(L.srvHub) }
  // Where the phone is held to scan: square in front of the hub screen, its screen towards the visitor.
  const HOME = { position: new V(-0.6, 0.02, 0.28), rotation: new THREE.Euler(-0.05, 0.42, 0) }
  const SCAN = { position: new V(-0.19 + SX, SY, HD + 0.2), rotation: new THREE.Euler(0, 0.12, 0) }
  let scanLine = -1
  const pulseMat = new THREE.MeshBasicMaterial({ color: 0x64d8eb })
  const pulses = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.007, 16, 12), pulseMat)
    scene.add(m)
    return m
  })
  const pulseLight = new THREE.PointLight(0x64d8eb, 0, 0.25, 1)
  scene.add(pulseLight)

  const tagAt: Record<TagId, () => THREE.Vector3> = {
    phone: () => phone.position.clone().add(new V(0, 0.1, 0)),
    server: () => server.position.clone().add(new V(0, 0.09, 0)),
    hub: () => new V(-0.19, 0.2, 0.13),
    cell: () => new V(0.19, 0.2, 0.13),
    https: () => L.phoneSrv.getPointAt(0.5),
    mqtt: () => L.srvHub.getPointAt(0.5),
    rs485: () => new V(0, -0.3, -0.04),
    camera: () => phone.position.clone().add(new V(0, 0.1, 0)),
  }

  const run = (curve: THREE.Curve<THREE.Vector3>, u: number, a: number, b: number, reverse = false) => {
    const k = clamp((u - a) / (b - a))
    if (k <= 0 || k >= 1) return false
    pulses.forEach((m, j) => {
      const t = clamp(k * 1.3 - j * 0.15)
      m.visible = t > 0 && t < 1
      m.position.copy(curve.getPointAt(reverse ? 1 - t : t))
    })
    pulseLight.position.copy((pulses[0] as THREE.Mesh).position)
    pulseLight.intensity = 0.6 * LIGHT
    return true
  }

  let width = 1
  let height = 1
  const projected = new V()

  return {
    resize() {
      ;({ width, height } = stage.resize(0.15))
    },

    update(q, time) {
      const step = Math.min(4, Math.floor(q * 5))
      const u = q * 5 - step
      pulses.forEach((m) => {
        m.visible = false
      })
      pulseLight.intensity = 0
      const show = { https: 0, mqtt: 0, rs485: 0, camera: 0 }
      let screen = screens.idle
      let mode: PhoneMode = 'book'
      let open = 0
      let pose = 0
      if (step === 0 && run(L.phoneSrv, u, 0.25, 0.85)) show.https = 1
      if (step === 1) {
        if (run(L.srvHub, u, 0.15, 0.6)) show.mqtt = 1
        if (u > 0.55) screen = screens.qr
      }
      if (step === 2) {
        // The phone comes up to the hub screen, scans the QR, then goes back and sends it to the server.
        screen = screens.qr
        pose = smooth(0, 0.22, u) * (1 - smooth(0.58, 0.78, u))
        mode = u > 0.5 ? 'wait' : 'scan'
        show.camera = pose * (1 - smooth(0.45, 0.5, u))
        const line = Math.round(((u * 3.2) % 1) * 24) / 24
        if (mode === 'scan' && line !== scanLine) {
          scanLine = line
          phones.scan.image = phoneCanvas('scan', current, line)
          phones.scan.needsUpdate = true
        }
        if (run(L.phoneSrv, u, 0.72, 0.98)) show.https = 1
      }
      if (step === 3) {
        screen = screens.qr
        mode = u > 0.75 ? 'open' : 'wait'
        if (run(L.srvHub, u, 0.05, 0.38)) show.mqtt = 1
        if (run(L.hubCell, u, 0.4, 0.65)) show.rs485 = 1
        open = smooth(0.62, 0.85, u)
      }
      if (step === 4) {
        screen = screens.ready
        mode = u > 0.8 ? 'loan' : 'open'
        open = 1 - smooth(0.12, 0.3, u)
        if (run(L.hubCell, u, 0.28, 0.5, true)) show.rs485 = 1
        if (run(L.srvHub, u, 0.52, 0.78, true)) show.mqtt = 1
      }
      if (glass.emissiveMap !== screen) {
        glass.emissiveMap = screen
        glass.needsUpdate = true
      }
      if (phoneScreen.map !== phones[mode]) {
        phoneScreen.map = phones[mode]
        phoneScreen.needsUpdate = true
      }
      pivot.rotation.y = -1.6 * open
      // The tool comes out once the door is open, before it closes again.
      const leave = smooth(0.765, 0.82, q)
      tool.position.set(0.19 - 0.05 * leave, -0.1 + 0.05 * Math.sin(leave * Math.PI), 0.02 + 0.42 * leave)
      tool.rotation.y = -0.5 * leave
      toolMat.opacity = 1 - smooth(0.6, 1, leave)
      tool.visible = leave < 0.999
      phone.position.copy(HOME.position).lerp(SCAN.position, pose)
      phone.rotation.set(HOME.rotation.x * (1 - pose), HOME.rotation.y + (SCAN.rotation.y - HOME.rotation.y) * pose, 0)
      arcs.phoneSrv.opacity = 0.18 + 0.5 * show.https
      arcs.srvHub.opacity = 0.18 + 0.5 * show.mqtt
      server.rotation.y = time * 0.0003

      const th = 0.22 + (q - 0.5) * 0.25
      const ph = 1.24
      const r = 2.35 * Math.max(1, 0.95 / camera.aspect)
      const target = new V(-0.06, 0.1, 0)
      stage.look(th, ph, r, target)
      renderer.render(scene, camera)

      const tags = {} as Record<TagId, { x: number; y: number; opacity: number }>
      for (const id of TAG_IDS) {
        projected.copy(tagAt[id]()).project(camera)
        const opacity = LINK_TAGS.includes(id) ? show[id as keyof typeof show] : id === 'phone' ? 1 - pose : 1
        tags[id] = { x: (projected.x * 0.5 + 0.5) * width, y: (-projected.y * 0.5 + 0.5) * height, opacity }
      }
      return { step, tags }
    },

    setText(next) {
      const redraw = (t: THREE.CanvasTexture, c: HTMLCanvasElement) => {
        t.image = c
        t.needsUpdate = true
      }
      redraw(screens.idle, screenCanvas('idle', next))
      redraw(screens.qr, screenCanvas('qr', next))
      redraw(screens.ready, screenCanvas('ready', next))
      current = next
      scanLine = -1
      for (const mode of PHONE_MODES) redraw(phones[mode], phoneCanvas(mode, next))
    },

    dispose() {
      stage.dispose([...Object.values(screens), ...Object.values(phones)])
    },
  }
}
