import * as THREE from 'three'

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

const V = THREE.Vector3
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
// The prototype ran three r128 (no colour management, legacy light units); these keep its look on current three.
const LIGHT = Math.PI

const std = (color: number, metalness: number, roughness: number) => new THREE.MeshStandardMaterial({ color, metalness, roughness })
function rbox(w: number, h: number, d: number, r: number, mat: THREE.Material) {
  const s = new THREE.Shape()
  const x = -w / 2
  const y = -h / 2
  r = Math.min(r, w / 2, h / 2)
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + h - r)
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  s.lineTo(x + r, y + h)
  s.quadraticCurveTo(x, y + h, x, y + h - r)
  s.lineTo(x, y + r)
  s.quadraticCurveTo(x, y, x + r, y)
  const b = Math.min(0.0012, d / 4)
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(d - 2 * b, 0.0005), bevelEnabled: true, bevelThickness: b, bevelSize: b * 0.8, bevelSegments: 3, curveSegments: 8 })
  g.center()
  const m = new THREE.Mesh(g, mat)
  m.castShadow = m.receiveShadow = true
  return m
}
function box(w: number, h: number, d: number, mat: THREE.Material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  m.castShadow = m.receiveShadow = true
  return m
}
function at<T extends THREE.Object3D>(m: T, x: number, y: number, z: number, parent: THREE.Object3D) {
  m.position.set(x, y, z)
  parent.add(m)
  return m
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
    const n = 25
    const s = 9
    const ox = (W - n * s) / 2
    const oy = 78
    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    x.fillStyle = '#F1F5FC'
    x.fillRect(ox - 10, oy - 10, n * s + 20, n * s + 20)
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
function phoneCanvas(mode: PhoneMode, t: HowSceneText) {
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
  THREE.ColorManagement.enabled = false
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.setClearColor(0x000000, 0)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 20)

  // Studio: soft boxes baked into the environment, a cool key with shadows, a blue rim, a shadow-catcher floor.
  const env = new THREE.Scene()
  env.add(new THREE.Mesh(new THREE.BoxGeometry(12, 12, 12), new THREE.MeshBasicMaterial({ color: 0x0a0f18, side: THREE.BackSide })))
  const panel = (w: number, h: number, color: number, k: number, pos: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }))
    m.position.set(...pos)
    m.lookAt(0, 0, 0)
    env.add(m)
  }
  panel(5, 5, 0xffffff, 2.6, [0, 5, 0])
  panel(2, 6, 0x9bbcff, 4, [5, 1.5, 1.5])
  panel(1.4, 6, 0xffffff, 2.2, [-5, 1, 0.5])
  panel(4, 2, 0xffffff, 1, [0, 1, 5])
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envMap = pmrem.fromScene(env, 0.035).texture
  scene.environment = envMap
  pmrem.dispose()
  const key = new THREE.DirectionalLight(0xf2f6ff, 2.2 * LIGHT)
  key.position.set(2.2, 1.6, 1.4)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.bias = -0.0004
  Object.assign(key.shadow.camera, { left: -1.2, right: 1.2, top: 1.2, bottom: -1.2, near: 0.5, far: 7 })
  scene.add(key)
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x0b1220, 0.4 * LIGHT))
  const rim = new THREE.DirectionalLight(0x4f7bff, 1.6 * LIGHT)
  rim.position.set(-1.8, 0.8, -1.6)
  scene.add(rim)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.ShadowMaterial({ opacity: 0.5 }))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.5
  ground.receiveShadow = true
  scene.add(ground)

  const M = {
    shell: std(0x1c2230, 0.6, 0.38),
    door: std(0x232a3a, 0.65, 0.3),
    black: std(0x141414, 0.2, 0.5),
    shield: std(0xdcdfe2, 1, 0.2),
    liner: std(0x10151f, 0.3, 0.7),
  }
  const T = 0.006
  const HW = 0.15
  const HH = 0.17
  const HD = 0.13
  const SX = -0.085
  const SY = 0.092

  const texture = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  }
  const screens = { idle: texture(screenCanvas('idle', text)), qr: texture(screenCanvas('qr', text)), ready: texture(screenCanvas('ready', text)) }
  const phones = Object.fromEntries(PHONE_MODES.map((mode) => [mode, texture(phoneCanvas(mode, text))])) as Record<PhoneMode, THREE.CanvasTexture>

  // Hub, closed, with its screen.
  const hub = new THREE.Group()
  hub.position.x = -0.19
  scene.add(hub)
  at(rbox(0.3, 0.34, 0.248, 0.004, M.shell), 0, 0, -0.006, hub)
  at(rbox(0.3, 0.34, 0.012, 0.004, M.door), 0, 0, HD + 0.006, hub)
  at(rbox(0.07, 0.096, 0.004, 0.002, M.black), SX, SY, HD + 0.0125, hub)
  const glass = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.06, metalness: 0.3, emissive: 0xffffff, emissiveMap: screens.idle, emissiveIntensity: 1.1 })
  at(new THREE.Mesh(new THREE.PlaneGeometry(0.0544, 0.0816), glass), SX, SY, HD + 0.0148, hub)
  at(box(0.004, 0.1, 0.003, M.black), 0.136, -0.02, HD + 0.0106, hub)

  // Cell A1: a hollow module, so the open door shows the compartment and the tool inside.
  const cell = new THREE.Group()
  cell.position.x = 0.19
  scene.add(cell)
  at(box(0.3, 0.34, T, M.shell), 0, 0, -HD + T / 2, cell)
  for (const sx of [-1, 1]) at(box(T, 0.34, 0.26, M.shell), sx * (HW - T / 2), 0, 0, cell)
  for (const sy of [-1, 1]) at(box(0.3, T, 0.26, M.shell), 0, sy * (HH - T / 2), 0, cell)
  at(box(0.3 - 2 * T, 0.34 - 2 * T, 0.001, M.liner), 0, 0, -HD + T + 0.0005, cell)
  const pivot = new THREE.Group()
  pivot.position.set(-HW, 0, HD + 0.006)
  cell.add(pivot)
  at(rbox(0.3, 0.34, 0.012, 0.004, M.door), HW, 0, 0, pivot)
  at(box(0.004, 0.1, 0.003, M.black), HW + 0.136, -0.02, 0.0046, pivot)
  const toolMat = std(0xe3b341, 0.1, 0.5)
  toolMat.transparent = true
  const tool = at(rbox(0.07, 0.13, 0.04, 0.008, toolMat), 0.19, -0.1, 0.02, scene)
  const cableMat = std(0xdfe5ee, 0.05, 0.45)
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
  const beamA = new V(-0.58, 0.09, 0.29)
  const beamB = new V(-0.19 + SX, SY, HD + 0.016)
  const beamMat = new THREE.MeshBasicMaterial({ color: 0x64d8eb, transparent: true, opacity: 0 })
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, beamA.distanceTo(beamB), 8), beamMat)
  beam.position.copy(beamA).lerp(beamB, 0.5)
  beam.quaternion.setFromUnitVectors(new V(0, 1, 0), beamB.clone().sub(beamA).normalize())
  scene.add(beam)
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
    camera: () => beamA.clone().lerp(beamB, 0.5),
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
      width = canvas.clientWidth || 1
      height = canvas.clientHeight || 1
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.fov = width < 900 ? 38 : 30
      // The scene sits right of the steps on wide screens, above them on narrow ones.
      if (width >= 900) camera.setViewOffset(width, height, -width * 0.15, 0, width, height)
      else camera.setViewOffset(width, height, 0, height * 0.14, width, height)
      camera.updateProjectionMatrix()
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
      let beamOpacity = 0
      if (step === 0 && run(L.phoneSrv, u, 0.25, 0.85)) show.https = 1
      if (step === 1) {
        if (run(L.srvHub, u, 0.15, 0.6)) show.mqtt = 1
        if (u > 0.55) screen = screens.qr
      }
      if (step === 2) {
        screen = screens.qr
        mode = u > 0.55 ? 'wait' : 'scan'
        beamOpacity = smooth(0, 0.2, u) * (1 - smooth(0.5, 0.6, u))
        show.camera = beamOpacity
        if (u > 0.55 && run(L.phoneSrv, u, 0.55, 0.95)) show.https = 1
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
      beamMat.opacity = 0.85 * beamOpacity
      arcs.phoneSrv.opacity = 0.18 + 0.5 * show.https
      arcs.srvHub.opacity = 0.18 + 0.5 * show.mqtt
      server.rotation.y = time * 0.0003

      const th = 0.22 + (q - 0.5) * 0.25
      const ph = 1.24
      const r = 2.35 * Math.max(1, 0.95 / camera.aspect)
      const target = new V(-0.06, 0.1, 0)
      camera.position.set(target.x + r * Math.sin(ph) * Math.sin(th), target.y + r * Math.cos(ph), target.z + r * Math.sin(ph) * Math.cos(th))
      camera.lookAt(target)
      camera.updateMatrixWorld()
      renderer.render(scene, camera)

      const tags = {} as Record<TagId, { x: number; y: number; opacity: number }>
      for (const id of TAG_IDS) {
        projected.copy(tagAt[id]()).project(camera)
        const opacity = LINK_TAGS.includes(id) ? show[id as keyof typeof show] : 1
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
      for (const mode of PHONE_MODES) redraw(phones[mode], phoneCanvas(mode, next))
    },

    dispose() {
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          for (const m of [o.material].flat()) m.dispose()
        }
      })
      for (const t of [...Object.values(screens), ...Object.values(phones), envMap]) t.dispose()
      renderer.dispose()
    },
  }
}
