import * as THREE from 'three'

/**
 * Shared pieces of the landing's three.js scenes (howScene, snapScene): the studio, the materials and
 * the 300 × 340 × 260 mm module of the three.js prototype (landing/aegis-landing.html). Imported only by
 * those scenes, so it stays in their lazy chunk.
 */

export const V = THREE.Vector3
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
/** Hermite ease of `v` between `a` and `b`, 0 before and 1 after. */
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
// The prototype ran three r128 (no colour management, legacy light units); this keeps its look on current three.
export const LIGHT = Math.PI

/** Module half sizes and wall thickness, in metres; SX, SY: centre of the hub screen on the door. */
export const MODULE = { T: 0.006, HW: 0.15, HH: 0.17, HD: 0.13, SX: -0.085, SY: 0.092 } as const

export const std = (color: number, metalness: number, roughness: number) => new THREE.MeshStandardMaterial({ color, metalness, roughness })

export function rbox(w: number, h: number, d: number, r: number, mat: THREE.Material) {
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

export function box(w: number, h: number, d: number, mat: THREE.Material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  m.castShadow = m.receiveShadow = true
  return m
}

export function at<T extends THREE.Object3D>(m: T, x: number, y: number, z: number, parent: THREE.Object3D) {
  m.position.set(x, y, z)
  parent.add(m)
  return m
}

export function materials() {
  return {
    shell: std(0x1c2230, 0.6, 0.38),
    door: std(0x232a3a, 0.65, 0.3),
    black: std(0x141414, 0.2, 0.5),
    shield: std(0xdcdfe2, 1, 0.2),
    liner: std(0x10151f, 0.3, 0.7),
    cable: std(0xdfe5ee, 0.05, 0.45),
  }
}
export type Materials = ReturnType<typeof materials>

/**
 * Renderer, scene and camera in the prototype's studio: soft boxes baked into the environment, a cool
 * key with shadows over ±`span` metres, a blue rim and a shadow-catcher floor at `floor`.
 * Throws when WebGL is unavailable.
 */
export function createStage(canvas: HTMLCanvasElement, span: number, floor = -0.5) {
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
  env.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose()
      ;(o.material as THREE.Material).dispose()
    }
  })

  const key = new THREE.DirectionalLight(0xf2f6ff, 2.2 * LIGHT)
  key.position.set(2.2, 1.6, 1.4)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.bias = -0.0004
  Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.5, far: 7 })
  scene.add(key)
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x0b1220, 0.4 * LIGHT))
  const rim = new THREE.DirectionalLight(0x4f7bff, 1.6 * LIGHT)
  rim.position.set(-1.8, 0.8, -1.6)
  scene.add(rim)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.ShadowMaterial({ opacity: 0.5 }))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = floor
  ground.receiveShadow = true
  scene.add(ground)

  return {
    renderer,
    scene,
    camera,
    key,
    /** Fits the canvas; on wide screens the subject sits right of the copy (`wide`: share of the width), above it on narrow ones. */
    resize(wide: number) {
      const width = canvas.clientWidth || 1
      const height = canvas.clientHeight || 1
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.fov = width < 900 ? 38 : 30
      if (width >= 900) camera.setViewOffset(width, height, -width * wide, 0, width, height)
      else camera.setViewOffset(width, height, 0, height * 0.14, width, height)
      camera.updateProjectionMatrix()
      return { width, height }
    },
    /** Points the camera at `target` from spherical angles `th` (around Y) and `ph` (from the top), `r` metres away. */
    look(th: number, ph: number, r: number, target: THREE.Vector3) {
      camera.position.set(target.x + r * Math.sin(ph) * Math.sin(th), target.y + r * Math.cos(ph), target.z + r * Math.sin(ph) * Math.cos(th))
      camera.lookAt(target)
      camera.updateMatrixWorld()
    },
    dispose(extra: readonly THREE.Texture[] = []) {
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          for (const m of [o.material].flat()) m.dispose()
        }
      })
      for (const t of [...extra, envMap]) t.dispose()
      renderer.dispose()
    },
  }
}

/** The hub, door closed: graphite shell, portrait screen top left, finger slot. Returns the group and its screen material. */
export function buildHub(M: Materials, screen?: THREE.Texture) {
  const { HD, SX, SY } = MODULE
  const hub = new THREE.Group()
  at(rbox(0.3, 0.34, 0.248, 0.004, M.shell), 0, 0, -0.006, hub)
  at(rbox(0.3, 0.34, 0.012, 0.004, M.door), 0, 0, HD + 0.006, hub)
  at(rbox(0.07, 0.096, 0.004, 0.002, M.black), SX, SY, HD + 0.0125, hub)
  const glass = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.06, metalness: 0.3, emissive: 0xffffff, emissiveMap: screen ?? null, emissiveIntensity: screen ? 1.1 : 0 })
  at(new THREE.Mesh(new THREE.PlaneGeometry(0.0544, 0.0816), glass), SX, SY, HD + 0.0148, hub)
  at(box(0.004, 0.1, 0.003, M.black), 0.136, -0.02, HD + 0.0106, hub)
  return { hub, glass }
}

/** A cell: hollow shell (five panels and a liner) and a door on its left hinge, `pivot`. */
export function buildCell(M: Materials) {
  const { T, HW, HH, HD } = MODULE
  const cell = new THREE.Group()
  at(box(0.3, 0.34, T, M.shell), 0, 0, -HD + T / 2, cell)
  for (const sx of [-1, 1]) at(box(T, 0.34, 0.26, M.shell), sx * (HW - T / 2), 0, 0, cell)
  for (const sy of [-1, 1]) at(box(0.3, T, 0.26, M.shell), 0, sy * (HH - T / 2), 0, cell)
  at(box(0.3 - 2 * T, 0.34 - 2 * T, 0.001, M.liner), 0, 0, -HD + T + 0.0005, cell)
  const pivot = new THREE.Group()
  pivot.position.set(-HW, 0, HD + 0.006)
  cell.add(pivot)
  at(rbox(0.3, 0.34, 0.012, 0.004, M.door), HW, 0, 0, pivot)
  at(box(0.004, 0.1, 0.003, M.black), HW + 0.136, -0.02, 0.0046, pivot)
  return { cell, pivot }
}
