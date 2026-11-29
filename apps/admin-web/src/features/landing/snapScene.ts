import * as THREE from 'three'
import { PATTERN_IDS, type PatternId } from './snapPatterns'
import { at, box, buildCell, buildHub, clamp, createStage, materials, MODULE, rbox, smooth, std, V } from './sceneKit'

/**
 * « Snap it together »: the hub hangs on the wall and three cells lock onto any free side, like Tetris
 * pieces, each with one Cat6 cable, RJ45 at both ends, back to its own hub port, run flat between the
 * modules and the wall. Seen from the front; scrolling walks the pieces. Between two, the cables
 * unplug, the cells move, the cables plug in again.
 */

type Slot = readonly [number, number]
/** Grid slots of the three cells per pattern, the hub at (0, 0). Cell k always uses hub port k. */
const PATTERNS: Record<PatternId, readonly [Slot, Slot, Slot]> = {
  t: [[-1, 0], [0, 1], [1, 0]],
  s: [[1, 0], [1, 1], [2, 1]],
  l: [[0, 1], [0, 2], [1, 0]],
  o: [[1, 0], [0, 1], [1, 1]],
  i: [[1, 0], [2, 0], [3, 0]],
}

export interface SnapScene {
  /** Pattern shown for progress `q`, and the hub tag's place on the canvas in CSS pixels. */
  update(q: number): { pattern: number; hub: { x: number; y: number } }
  resize(): void
  dispose(): void
}

const GAP = 0.004
const STEP_X = 2 * MODULE.HW + GAP
const STEP_Y = 2 * MODULE.HH + GAP
const PORT_Y = -0.12
const Z0 = -MODULE.HD - 0.008
const ZR = -MODULE.HD - 0.03
/** The wall the modules hang on, just behind the cable runs. */
const WALL_Z = -MODULE.HD - 0.07
const HUB_PORTS = [-0.06, 0, 0.06] as const
const slotAt = ([i, j]: Slot) => new V(i * STEP_X, j * STEP_Y, 0)
/** Share of the scroll spent on the pieces; the rest opens every door. */
const PIECES_END = 0.84
/** One tool per module, so every open door shows a locker in use. */
const TOOLS = [
  { size: [0.07, 0.13, 0.04], color: 0xe3b341 },
  { size: [0.16, 0.06, 0.08], color: 0x315ee8 },
  { size: [0.06, 0.15, 0.06], color: 0xff8f8f },
  { size: [0.12, 0.09, 0.05], color: 0x6fdca4 },
] as const

type Link = 'off' | 'moving' | 'linked'

/** The hub screen: a live map of the piece, the hub filled, each cell outlined by its link state. No words. */
function mapCanvas(slots: readonly Slot[], links: readonly Link[], open: boolean) {
  const W = 320
  const H = 480
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const x = c.getContext('2d') as CanvasRenderingContext2D
  x.fillStyle = '#070C13'
  x.fillRect(0, 0, W, H)
  x.font = '500 15px "Geist Mono Variable", ui-monospace, monospace'
  x.fillStyle = '#8CAEFF'
  x.fillText('AEGIS', 24, 42)
  const all = [[0, 0] as Slot, ...slots]
  const is = all.map(([i]) => i)
  const js = all.map(([, j]) => j)
  const cols = Math.max(...is) - Math.min(...is) + 1
  const rows = Math.max(...js) - Math.min(...js) + 1
  const size = Math.min(260 / cols, 260 / rows, 78)
  const ox = (W - cols * size) / 2
  const oy = 230 + (rows * size) / 2
  all.forEach(([i, j], index) => {
    const link = index === 0 ? 'linked' : (links[index - 1] as Link)
    if (link === 'off') return
    const px = ox + (i - Math.min(...is)) * size + 5
    const py = oy - (j - Math.min(...js) + 1) * size + 5
    const w = size - 10
    x.beginPath()
    x.roundRect(px, py, w, w, 8)
    x.setLineDash(link === 'moving' ? [8, 6] : [])
    x.lineWidth = 4
    if (open) {
      x.fillStyle = 'rgba(100, 216, 235, 0.16)'
      x.strokeStyle = '#64D8EB'
    } else if (index === 0) {
      x.fillStyle = '#315EE8'
      x.strokeStyle = '#8CAEFF'
    } else {
      x.fillStyle = '#0D1520'
      x.strokeStyle = link === 'linked' ? '#6FDCA4' : '#ABB9CD'
    }
    x.fill()
    x.stroke()
    if (index > 0 && link === 'linked' && !open) {
      x.fillStyle = '#6FDCA4'
      x.beginPath()
      x.arc(px + w - 12, py + 12, 5, 0, 7)
      x.fill()
    }
  })
  x.setLineDash([])
  // One dot per linked cell along the bottom.
  links.forEach((link, k) => {
    x.fillStyle = link === 'linked' ? '#6FDCA4' : '#243246'
    x.beginPath()
    x.arc(24 + k * 22, 440, 6, 0, 7)
    x.fill()
  })
  return c
}

/** The run of cell `k` in slot `slot`: off the hub port, along the back panels, into the cell port. */
function run(k: number, slot: Slot) {
  const cell = slotAt(slot)
  const px = HUB_PORTS[k] as number
  // Each cable keeps its own lane, so three runs side by side read as three cables, not one.
  const lane = k * 0.011
  const z = ZR - lane
  const x = cell.x + px * 0.5
  const points = [
    new V(px, PORT_Y, Z0),
    new V(px, PORT_Y - lane, z),
    new V(x, PORT_Y - lane, z),
    new V(x, cell.y + PORT_Y - lane, z),
    new V(cell.x, cell.y + PORT_Y, z),
    new V(cell.x, cell.y + PORT_Y, Z0),
  ].filter((p, i, all) => i === 0 || p.distanceTo(all[i - 1] as THREE.Vector3) > 1e-4)
  return new THREE.CatmullRomCurve3(points, false, 'centripetal')
}

export function createSnapScene(canvas: HTMLCanvasElement): SnapScene {
  const stage = createStage(canvas, 1.6, -3)
  const { renderer, scene, camera } = stage
  // The page itself is the wall: the plane only catches the modules' shadows.
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(12, 8), new THREE.ShadowMaterial({ opacity: 0.4 }))
  wall.position.set(0.4, 0.4, WALL_Z)
  wall.receiveShadow = true
  scene.add(wall)
  const M = materials()
  const { HD } = MODULE

  const screen = new THREE.CanvasTexture(mapCanvas([], ['off', 'off', 'off'], false))
  screen.colorSpace = THREE.SRGBColorSpace
  screen.anisotropy = 8
  let drawnKey = ''
  const { hub, pivot: hubDoor } = buildHub(M, screen)
  scene.add(hub)
  const tool = (index: number, parent: THREE.Object3D) => {
    const { size, color } = TOOLS[index] as (typeof TOOLS)[number]
    at(rbox(size[0], size[1], size[2], 0.008, std(color, 0.1, 0.5)), 0, -MODULE.HH + MODULE.T + size[1] / 2, -0.02, parent)
  }
  tool(0, hub)
  const glowMats = HUB_PORTS.map(() => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x64d8eb, emissiveIntensity: 0 }))
  HUB_PORTS.forEach((px, k) => {
    at(box(0.017, 0.014, 0.01, M.shield), px, PORT_Y, -HD - 0.002, hub)
    at(box(0.012, 0.003, 0.002, glowMats[k] as THREE.Material), px, PORT_Y + 0.011, -HD - 0.002, hub)
  })
  // Only the hub plugs into the wall.
  at(new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.01, 20), M.black), 0.11, -0.13, -HD - 0.005, hub).rotation.x = Math.PI / 2
  const power = new THREE.CatmullRomCurve3([new V(0.11, -0.13, Z0), new V(0.11, -0.13, ZR), new V(0.11, -0.2, WALL_Z + 0.006), new V(0.1, -0.6, WALL_Z + 0.006), new V(0.1, -2.5, WALL_Z + 0.006)])
  at(new THREE.Mesh(new THREE.TubeGeometry(power, 80, 0.0038, 8, false), std(0x0f1218, 0.1, 0.5)), 0, 0, 0, scene)

  const cells = [0, 1, 2].map((k) => {
    const mats: THREE.Material[] = []
    const { cell, pivot } = buildCell(M)
    tool(k + 1, cell)
    at(box(0.017, 0.014, 0.01, M.shield), 0, PORT_Y, -HD - 0.002, cell)
    // Own materials per cell, so a cell can fade in without fading the others.
    cell.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.material = (o.material as THREE.Material).clone()
        mats.push(o.material)
      }
    })
    scene.add(cell)
    return { cell, mats, pivot }
  })

  const plugs = (n: number) =>
    Array.from({ length: n }, () => {
      const plug = box(0.012, 0.011, 0.016, M.shield)
      scene.add(plug)
      return plug
    })
  const cables = PATTERN_IDS.map((id) =>
    PATTERNS[id].map((slot, k) => {
      const curve = run(k, slot)
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, 0.0032, 8, false), M.cable)
      mesh.castShadow = true
      mesh.visible = false
      scene.add(mesh)
      return { curve, mesh, count: mesh.geometry.index?.count ?? 0 }
    }),
  )
  const ends = plugs(6)
  const projected = new V()
  let width = 1
  let height = 1

  const extent = (id: PatternId) => {
    const slots = [[0, 0] as Slot, ...PATTERNS[id]]
    const xs = slots.map(([i]) => i * STEP_X)
    const ys = slots.map(([, j]) => j * STEP_Y)
    const min = new V(Math.min(...xs), Math.min(...ys), 0)
    const max = new V(Math.max(...xs), Math.max(...ys), 0)
    return { centre: min.clone().add(max).multiplyScalar(0.5), size: Math.max(max.x - min.x + 0.3, (max.y - min.y + 0.34) * 1.3) }
  }

  return {
    resize() {
      ;({ width, height } = stage.resize(0.17))
    },

    update(q) {
      const n = PATTERN_IDS.length
      const p = clamp(q / PIECES_END)
      const seg = Math.min(n - 1, Math.floor(p * n))
      const u = p * n - seg
      const links: Link[] = []
      const cur = PATTERN_IDS[seg] as PatternId
      const prev = seg > 0 ? (PATTERN_IDS[seg - 1] as PatternId) : null
      ends.forEach((plug) => {
        plug.visible = false
      })
      for (const set of cables) for (const c of set) c.mesh.visible = false

      cells.forEach(({ cell, mats, pivot }, k) => {
        pivot.rotation.y = -1.6 * smooth(0.87 + 0.025 * (k + 1), 0.95 + 0.025 * (k + 1), q)
        const to = slotAt(PATTERNS[cur][k] as Slot)
        const from = prev ? slotAt(PATTERNS[prev][k] as Slot) : to.clone().add(new V(0, 1.1, 0.25))
        const moves = from.distanceTo(to) > 1e-4
        const m = smooth(0.22 + 0.07 * k, 0.48 + 0.07 * k, u)
        // A moving cell comes forward, past the others, before it locks into its new slot.
        cell.position.copy(from).lerp(to, m).add(new V(0, 0, moves && prev ? 0.36 * Math.sin(Math.PI * m) : 0))
        const opacity = prev ? 1 : m
        cell.visible = opacity > 0.01
        for (const mat of mats) {
          mat.opacity = opacity
          mat.transparent = opacity < 0.999
          mat.depthWrite = opacity > 0.6
        }

        // Unplug the old run if the cell moves, then plug the new one in once the cell has locked.
        const unplug = prev && moves ? 1 - smooth(0.03 + 0.03 * k, 0.17 + 0.03 * k, u) : 0
        const plug = prev && !moves ? 1 : smooth(0.6 + 0.06 * k, 0.8 + 0.06 * k, u)
        const shown = unplug > 0.002 ? { c: cables[seg - 1]?.[k], f: unplug } : { c: cables[seg]?.[k], f: plug }
        links[k] = shown.f > 0.995 && unplug <= 0.002 ? 'linked' : opacity > 0.05 ? 'moving' : 'off'
        if (!shown.c || shown.f <= 0.002) {
          ;(glowMats[k] as THREE.MeshStandardMaterial).emissiveIntensity = 0
          return
        }
        shown.c.mesh.visible = true
        shown.c.mesh.geometry.setDrawRange(0, Math.floor((shown.f * shown.c.count) / 48) * 48)
        const [hubEnd, tip] = [ends[2 * k] as THREE.Mesh, ends[2 * k + 1] as THREE.Mesh]
        hubEnd.visible = true
        hubEnd.position.copy(shown.c.curve.getPointAt(0.002))
        hubEnd.lookAt(shown.c.curve.getPointAt(0.02))
        tip.visible = true
        tip.position.copy(shown.c.curve.getPointAt(Math.min(0.998, shown.f)))
        tip.lookAt(shown.c.curve.getPointAt(Math.max(0, shown.f - 0.02)))
        ;(glowMats[k] as THREE.MeshStandardMaterial).emissiveIntensity = shown.f > 0.995 ? 3 : 0
      })

      // Every module is a locker: at the end, the hub door opens, then each cell's.
      const opened = smooth(0.86, 0.94, q)
      hubDoor.rotation.y = -1.6 * opened
      const key = `${seg}|${links.join()}|${opened > 0.3}`
      if (key !== drawnKey) {
        drawnKey = key
        screen.image = mapCanvas(PATTERNS[cur], links, opened > 0.3)
        screen.needsUpdate = true
      }

      // From the front, a little to the right, framed on the piece.
      const a = extent(prev ?? cur)
      const b = extent(cur)
      const blend = prev ? smooth(0.2, 0.6, u) : 1
      const target = a.centre.clone().lerp(b.centre, blend)
      const size = a.size + (b.size - a.size) * blend
      const r = (1.5 + 2.1 * size) * Math.max(1, 0.95 / camera.aspect)
      stage.look(0.32 + 0.1 * (q - 0.5), 1.42 - 0.1 * opened, r, target)
      renderer.render(scene, camera)

      const toScreen = (p: THREE.Vector3) => {
        projected.copy(p).project(camera)
        return { x: (projected.x * 0.5 + 0.5) * width, y: (-projected.y * 0.5 + 0.5) * height }
      }
      return {
        pattern: seg,
        hub: toScreen(new V(0, MODULE.HH + 0.04, MODULE.HD)),
      }
    },

    dispose() {
      stage.dispose([screen])
    },
  }
}

