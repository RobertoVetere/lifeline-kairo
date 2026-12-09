/**
 * Lifeline Twin entry point: loads the recorded QNX sessions, builds the X-ray car on Meta's IWSDK and plays the
 * session back in the browser (orbit + HUD) or in a headset (VR or AR passthrough, with a floating panel).
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { SessionMode, World, createSystem } from '@iwsdk/core'
import { Hud } from './hud.ts'
import { SandboxCore } from './sandbox.ts'
import { parseSession, tickAt, type Session } from './session.ts'
import { loadCar } from './twin/car.ts'
import { TwinRig, type InfoState, type UnitId } from './twin/rig.ts'
import { XRPanel, applySandboxButton } from './xrpanel.ts'

type IndexEntry = { id: string; title: string; file: string }

const SPEEDS = [10, 30, 60]

async function main(): Promise<void> {
  const container = document.getElementById('scene') as HTMLElement
  const index = (await (await fetch('sessions/index.json')).json()) as IndexEntry[]
  const params = new URLSearchParams(location.search)

  const world = await World.create(container, {
    xr: { sessionMode: SessionMode.ImmersiveVR, offer: 'none' },
    render: { fov: 45, near: 0.05, far: 100, camera: { position: [3.7, 2.1, 4.3], lookAt: [0, 0.6, 0] } },
    features: {},
  })
  const scene = world.scene
  const background = new THREE.Color('#03060b')
  scene.background = background
  scene.fog = new THREE.Fog(0x03060b, 9, 22)
  scene.add(new THREE.HemisphereLight(0x9fd8ff, 0x0b1420, 1.1))
  const key = new THREE.DirectionalLight(0xffffff, 1.2)
  key.position.set(3, 6, 4)
  scene.add(key)

  const car = await loadCar(params.get('car') === 'concept' ? 'models/car.glb' : 'models/minivan.glb')
  const rig = new TwinRig(car)
  scene.add(rig.group)

  // Session state and playback clock.
  const sessions = new Map<string, Session>()
  let session: Session | null = null
  let ms = 0
  let playing = params.get('paused') === null
  let speed = 30
  const load = async (id: string): Promise<void> => {
    const entry = index.find((e) => e.id === id) ?? index[0]
    if (!entry) return
    let s = sessions.get(entry.id)
    if (!s) {
      s = parseSession(await (await fetch(`sessions/${entry.file}`)).text())
      sessions.set(entry.id, s)
    }
    session = s
    ms = Number(params.get('t') ?? 0) * 1000
    rig.setSession(s)
    hud.setSession(s)
  }
  const infoAt = (t: number): InfoState => {
    if (!session) return 'normal'
    let state: InfoState = 'normal'
    for (const e of session.events) {
      if (e.t_ms > t) break
      if (e.event === 'infotainment_hog') state = 'hog'
      if (e.event === 'infotainment_calm') state = 'normal'
      if (e.event === 'infotainment_crash' && t - e.t_ms < 25000) state = 'crashed'
    }
    return state
  }

  // The decision core in WebAssembly for "try to break it"; the twin still works if it fails to load.
  const core = await SandboxCore.load('sandbox/lifeline.wasm').catch((e: unknown) => {
    console.error('sandbox core', e)
    return null
  })
  const runSandbox = (o: Parameters<SandboxCore['run']>[0]): void => {
    if (!core) return
    const fresh = session?.header.source !== 'wasm'
    const s = core.run(o)
    const keep = fresh ? Number(params.get('t') ?? 0) * 1000 : ms
    session = s
    ms = Math.min(keep, s.durationMs)
    rig.setSession(s)
    hud.setSession(s)
    if (fresh) playing = params.get('paused') === null
  }

  const hud = new Hud(
    {
      togglePlay: () => (playing = !playing),
      setSpeed: (x) => (speed = x),
      seek: (t) => (ms = Math.max(0, Math.min(t, session?.durationMs ?? 0))),
      chooseScenario: (id) => void load(id),
      enterXR: (mode) => enterXR(mode),
      select: (id) => rig.select(rig.getSelected() === id ? null : id),
      ...(core ? { runSandbox } : {}),
    },
    index,
  )
  const xr = navigator.xr
  const [vr, ar] = xr
    ? await Promise.all([xr.isSessionSupported('immersive-vr').catch(() => false), xr.isSessionSupported('immersive-ar').catch(() => false)])
    : [false, false]
  hud.setXRSupport(vr, ar)
  if (params.get('scenario') === 'sandbox' && core) (document.querySelector('#tabs button.try') as HTMLButtonElement | null)?.click()
  else await load(params.get('scenario') ?? index[0]?.id ?? '')
  const sel = params.get('select')
  if (sel) rig.select(sel as UnitId)

  // Browser camera.
  const controls = new OrbitControls(world.camera, world.renderer.domElement)
  controls.target.set(0, 0.6, 0)
  controls.enableDamping = true
  controls.minDistance = 2
  controls.maxDistance = 14
  controls.maxPolarAngle = Math.PI * 0.49
  controls.autoRotate = params.get('still') === null
  controls.autoRotateSpeed = 0.35
  controls.update()

  // Picking with the mouse.
  const ray = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  let downAt = { x: 0, y: 0 }
  world.renderer.domElement.addEventListener('pointerdown', (e) => {
    downAt = { x: e.clientX, y: e.clientY }
    controls.autoRotate = false
  })
  world.renderer.domElement.addEventListener('pointerup', (e) => {
    if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) return
    const r = world.renderer.domElement.getBoundingClientRect()
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(pointer, world.camera)
    const hit = ray.intersectObjects(rig.pickables(), false)[0]
    const id = (hit?.object.userData.unit as UnitId | undefined) ?? null
    rig.select(id && rig.getSelected() === id ? null : id)
  })

  // XR: floating panel, controller / hand rays, real-size or table-size car.
  const panel = new XRPanel()
  scene.add(panel.mesh)
  let tableScale = false
  const place = (inXR: boolean): void => {
    const scale = inXR && tableScale ? 0.22 : 1
    rig.group.scale.setScalar(scale)
    rig.group.position.set(0, inXR && tableScale ? 0.75 : 0, inXR ? (tableScale ? -0.9 : -3.4) : 0)
    panel.mesh.position.set(inXR ? (tableScale ? 0.65 : 1.9) : 0, 1.35, inXR ? (tableScale ? -1.0 : -2.4) : 0)
    panel.mesh.rotation.y = inXR ? -0.45 : 0
    panel.mesh.visible = inXR
  }
  const enterXR = (mode: 'vr' | 'ar'): void => {
    scene.background = mode === 'ar' ? null : background
    scene.fog = mode === 'ar' ? null : scene.fog
    world.launchXR({ sessionMode: mode === 'ar' ? SessionMode.ImmersiveAR : SessionMode.ImmersiveVR })
  }
  world.renderer.xr.addEventListener('sessionstart', () => place(true))
  world.renderer.xr.addEventListener('sessionend', () => {
    scene.background = background
    scene.fog = new THREE.Fog(0x03060b, 9, 22)
    place(false)
  })
  const xrRay = new THREE.Raycaster()
  for (let i = 0; i < 2; i++) {
    const ctrl = world.renderer.xr.getController(i)
    world.player.add(ctrl)
    ctrl.addEventListener('select', () => {
      const m = new THREE.Matrix4().extractRotation(ctrl.matrixWorld)
      xrRay.ray.origin.setFromMatrixPosition(ctrl.matrixWorld)
      xrRay.ray.direction.set(0, 0, -1).applyMatrix4(m)
      const hits = xrRay.intersectObjects([panel.mesh, ...rig.pickables()], false)
      const h = hits[0]
      if (!h) return
      if (h.object === panel.mesh && h.uv) {
        const b = panel.hit(h.uv)
        if (b === 'play') playing = !playing
        if (b === 'speed') speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 30
        if (b === 'next' && session) {
          const i = index.findIndex((e) => e.id === session?.header.scenario)
          void load(index[(i + 1) % index.length]?.id ?? '')
        }
        if (b === 'sandbox' && core) {
          panel.sandbox ??= { outsideC: 40, socPct: 40, vehicle: 0, place: 0, occupant: 1, minutes: 30 }
          runSandbox(panel.sandbox)
        }
        if (b && panel.sandbox && session?.header.source === 'wasm' && applySandboxButton(panel.sandbox, b)) runSandbox(panel.sandbox)
        if (b === 'scale') {
          tableScale = !tableScale
          place(true)
        }
        return
      }
      const id = (h.object.userData.unit as UnitId | undefined) ?? null
      rig.select(id && rig.getSelected() === id ? null : id)
    })
  }

  // Per-frame update inside IWSDK's loop.
  class TwinSystem extends createSystem({}) {
    override update(delta: number, time: number): void {
      if (!session) return
      const dt = Math.min(delta, 0.1)
      if (playing) {
        ms += dt * 1000 * speed
        if (ms >= session.durationMs) ms = 0
      }
      const t = tickAt(session, ms)
      const info = infoAt(ms)
      rig.update(t, info, time, dt, playing)
      if (!world.renderer.xr.isPresenting) {
        controls.update()
        hud.render(t, ms, playing, rig.getSelected(), info)
      } else panel.render(t, session, ms, speed, rig.getSelected(), info)
    }
  }
  world.registerSystem(TwinSystem)

  // Frame-by-frame capture for the demo video (?capture): the renderer drives the clock and the camera.
  if (params.has('capture')) {
    controls.enabled = false
    controls.enableDamping = false
    controls.autoRotate = false
    const cursor = document.createElement('div')
    cursor.style.cssText =
      'position:fixed;z-index:99;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;border:2px solid #fff;' +
      'background:rgba(255,255,255,0.18);box-shadow:0 0 14px rgba(0,0,0,0.6);pointer-events:none;display:none;transition:none'
    document.body.append(cursor)
    const capture = {
      setMs: (t: number) => (ms = Math.max(0, Math.min(t, session?.durationMs ?? 0))),
      setPlaying: (p: boolean) => (playing = p),
      setSpeed: (x: number) => (speed = x),
      select: (id: UnitId | null) => rig.select(id),
      load: (id: string) => load(id),
      setCamera: (pos: number[], target: number[], fov: number) => {
        world.camera.position.set(pos[0] ?? 0, pos[1] ?? 0, pos[2] ?? 0)
        controls.target.set(target[0] ?? 0, target[1] ?? 0, target[2] ?? 0)
        const cam = world.camera as THREE.PerspectiveCamera
        if (cam.fov !== fov) {
          cam.fov = fov
          cam.updateProjectionMatrix()
        }
        world.camera.lookAt(controls.target)
      },
      unitCenter: (id: UnitId) => {
        const m = rig.pickables().find((o) => o.userData.unit === id)
        if (!m) return null
        const c = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3())
        return [c.x, c.y, c.z]
      },
      hud: (on: boolean) => document.body.classList.toggle('no-hud', !on),
      cursor: (x: number, y: number, show: boolean, down: boolean) => {
        cursor.style.display = show ? 'block' : 'none'
        cursor.style.left = `${x}px`
        cursor.style.top = `${y}px`
        cursor.style.transform = down ? 'scale(0.75)' : 'none'
      },
    }
    const style = document.createElement('style')
    style.textContent = 'body.no-hud .hud, body.no-hud .panel, body.no-hud #timeline, body.no-hud #note { display: none !important; }'
    document.head.append(style)
    ;(window as unknown as { __capture: typeof capture }).__capture = capture
  }
  document.body.dataset.ready = '1'
}

main().catch((e: unknown) => {
  console.error(e)
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#ff6b6b;padding:20px">${String(e)}</pre>`)
})
