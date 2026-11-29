/**
 * The X-ray twin: electronic units placed where they sit in a real car, the harness between them with message
 * pulses, and the physical effects (cabin heat, radar, airflow, lights, horn, alarm, emergency call).
 * Everything is driven by the recorded QNX decision of the current tick.
 */
import * as THREE from 'three'
import type { CarRig } from './car.ts'
import { makeLabel, type Label } from './label.ts'
import { dotTexture, heatMaterial, unitMaterial } from './materials.ts'
import { BIT, HVAC, OCCUPANTS, RADAR_LOST, REASONS, STAGES, interlockTexts, type Session, type Tick } from '../session.ts'

export type UnitId = 'qnx' | 'gateway' | 'radar' | 'climate' | 'body' | 'power' | 'telematics' | 'infotainment'

/** What the infotainment stand-in is doing at the current time (from the recorded fault injections). */
export type InfoState = 'normal' | 'hog' | 'crashed'

type UnitDef = {
  id: UnitId
  name: string
  color: string
  pos: [number, number, number]
  size: [number, number, number]
  bus: 'can' | 'eth'
}

const UNITS: UnitDef[] = [
  { id: 'qnx', name: 'Central computer · QNX OS 8.0', color: '#39ff9c', pos: [0, 0.36, -0.62], size: [0.34, 0.07, 0.24], bus: 'eth' },
  { id: 'gateway', name: 'Zonal gateway · STM32', color: '#ffd23f', pos: [0.28, 0.3, 0.33], size: [0.16, 0.05, 0.12], bus: 'eth' },
  { id: 'radar', name: 'Cabin radar ECU · STM32', color: '#4cc9ff', pos: [0, 0.95, -0.08], size: [0.12, 0.03, 0.12], bus: 'can' },
  { id: 'climate', name: 'Climate ECU · STM32', color: '#7c8cff', pos: [0, 0.52, 0.42], size: [0.18, 0.05, 0.1], bus: 'can' },
  { id: 'body', name: 'Body ECU · STM32', color: '#ff8a3d', pos: [-0.62, 0.32, 0.36], size: [0.14, 0.05, 0.1], bus: 'can' },
  { id: 'power', name: 'Battery ECU · STM32', color: '#c77dff', pos: [0, 0.12, -0.05], size: [0.7, 0.05, 0.9], bus: 'can' },
  { id: 'telematics', name: 'Telematics · phone & eCall', color: '#ff4d6d', pos: [0, 0.9, 0.32], size: [0.12, 0.03, 0.08], bus: 'can' },
  { id: 'infotainment', name: 'Infotainment', color: '#9aa7b8', pos: [0.18, 0.62, 0.46], size: [0.22, 0.12, 0.02], bus: 'eth' },
]

type Unit = UnitDef & {
  mesh: THREE.Mesh
  mat: THREE.MeshStandardMaterial
  label: Label
  tag: Label
  tube: THREE.Mesh | null
  wire: THREE.CurvePath<THREE.Vector3>
  wireMat: THREE.MeshBasicMaterial
  activity: number
}

type Pulse = { sprite: THREE.Sprite; path: THREE.CurvePath<THREE.Vector3>; t: number; dur: number; reverse: boolean; then?: () => void }

const FLOOR_Y = 0.07

function harness(from: THREE.Vector3, to: THREE.Vector3, sideOffset: number): THREE.CurvePath<THREE.Vector3> {
  const path = new THREE.CurvePath<THREE.Vector3>()
  const a = from.clone()
  const b = new THREE.Vector3(from.x, FLOOR_Y, from.z)
  const c = new THREE.Vector3(from.x + sideOffset, FLOOR_Y, to.z)
  const d = new THREE.Vector3(to.x, FLOOR_Y, to.z)
  const e = to.clone()
  const pts = [a, b, c, d, e]
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i] as THREE.Vector3
    const q = pts[i + 1] as THREE.Vector3
    if (p.distanceTo(q) > 1e-4) path.add(new THREE.LineCurve3(p, q))
  }
  return path
}

/** The X-ray twin scene graph and its per-frame update. */
export class TwinRig {
  readonly group = new THREE.Group()
  private readonly units = new Map<UnitId, Unit>()
  private readonly pulses: Pulse[] = []
  private readonly pool: THREE.Sprite[] = []
  private readonly dot = dotTexture()
  private readonly heat = heatMaterial()
  private readonly heatBox: THREE.Mesh
  private readonly radarCone: THREE.Mesh
  private readonly cloud: THREE.Points
  private readonly cloudBase: Float32Array
  private readonly air: THREE.Points
  private readonly airSeed: Float32Array
  private readonly rings: THREE.Mesh[] = []
  private readonly beacon: THREE.Mesh
  private readonly beaconLabel: Label
  private readonly blockLabel: Label
  private readonly occLabel: Label
  private readonly garage: THREE.LineSegments
  private readonly coFog: THREE.Mesh
  private readonly ground: THREE.Mesh
  private selected: UnitId | null = null
  private lastKey = ''
  private sensorClock = 0
  private session: Session | null = null
  private seat: THREE.Vector3

  readonly car: CarRig

  constructor(car: CarRig) {
    this.car = car
    this.group.add(car.root)
    const at = car.at

    // Ground: soft disc + grid.
    const grid = new THREE.GridHelper(14, 56, 0x1d4a66, 0x0e2436)
    ;(grid.material as THREE.Material).transparent = true
    ;(grid.material as THREE.Material).opacity = 0.55
    this.group.add(grid)
    this.ground = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 64),
      new THREE.MeshBasicMaterial({ color: 0x0a3550, transparent: true, opacity: 0.35, depthWrite: false }),
    )
    this.ground.rotation.x = -Math.PI / 2
    this.ground.position.y = 0.002
    this.group.add(this.ground)

    // Units and harness.
    const gatewayPos = at(...(UNITS[1] as UnitDef).pos)
    const qnxPos = at(...(UNITS[0] as UnitDef).pos)
    UNITS.forEach((def, i) => {
      const mat = unitMaterial(def.color)
      const s = def.size
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(s[0], s[1], s[2]), mat)
      mesh.position.copy(at(...def.pos))
      mesh.userData.unit = def.id
      mesh.renderOrder = 5
      this.group.add(mesh)
      const label = makeLabel(1.25)
      label.sprite.position.copy(mesh.position).add(new THREE.Vector3(0, 0.34, 0))
      label.sprite.visible = false
      this.group.add(label.sprite)
      const tag = makeLabel(0.75)
      tag.set(def.name.split(' · ')[0] ?? def.name, [], def.color)
      tag.sprite.center.set(0.5, 0.82)
      tag.sprite.position.copy(mesh.position).add(new THREE.Vector3(0, 0.12, 0))
      this.group.add(tag.sprite)
      const target = def.id === 'gateway' ? qnxPos : def.bus === 'eth' ? qnxPos : gatewayPos
      const wire = def.id === 'qnx' ? new THREE.CurvePath<THREE.Vector3>() : harness(mesh.position, target, (i % 3 - 1) * 0.06)
      const wireMat = new THREE.MeshBasicMaterial({
        color: def.bus === 'eth' || def.id === 'gateway' ? 0x39ff9c : 0xffa53a,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
      let tube: THREE.Mesh | null = null
      if (wire.curves.length) {
        tube = new THREE.Mesh(new THREE.TubeGeometry(wire as unknown as THREE.Curve<THREE.Vector3>, 64, 0.008, 6, false), wireMat)
        tube.renderOrder = 4
        this.group.add(tube)
      }
      this.units.set(def.id, { ...def, mesh, mat, label, tag, tube, wire, wireMat, activity: 0 })
    })

    // Cabin air volume.
    const cabMin = at(-0.72, 0.28, -0.5)
    const cabMax = at(0.72, 0.84, 0.36)
    const cab = new THREE.BoxGeometry(cabMax.x - cabMin.x, cabMax.y - cabMin.y, cabMax.z - cabMin.z, 1, 1, 1)
    cab.translate((cabMin.x + cabMax.x) / 2, (cabMin.y + cabMax.y) / 2, (cabMin.z + cabMax.z) / 2)
    this.heat.uniforms.uMin!.value = cabMin
    this.heat.uniforms.uMax!.value = cabMax
    this.heatBox = new THREE.Mesh(cab, this.heat)
    this.heatBox.renderOrder = 1
    this.group.add(this.heatBox)

    // Occupant seat (rear, passenger side) and radar returns.
    this.seat = at(0.42, 0.46, -0.3)
    const n = 900
    this.cloudBase = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      // Ellipsoid shell biased to a small seated body: torso + head.
      const head = i < n * 0.22
      const u = Math.random() * Math.PI * 2
      const v = Math.acos(2 * Math.random() - 1)
      const r = head ? 0.085 : 0.16
      const sy = head ? 1 : 1.35
      this.cloudBase[i * 3] = Math.sin(v) * Math.cos(u) * r * 0.9
      this.cloudBase[i * 3 + 1] = Math.cos(v) * r * sy + (head ? 0.3 : 0.05)
      this.cloudBase[i * 3 + 2] = Math.sin(v) * Math.sin(u) * r * 0.75
    }
    const cg = new THREE.BufferGeometry()
    cg.setAttribute('position', new THREE.BufferAttribute(this.cloudBase.slice(), 3))
    this.cloud = new THREE.Points(
      cg,
      new THREE.PointsMaterial({ size: 0.032, map: this.dot, color: 0x5dffb0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    )
    this.cloud.position.copy(this.seat)
    this.cloud.renderOrder = 6
    this.group.add(this.cloud)
    this.occLabel = makeLabel(0.8)
    this.occLabel.sprite.position.copy(this.seat).add(new THREE.Vector3(0, 0.62, 0))
    this.group.add(this.occLabel.sprite)

    // Radar sweep cone from the roof unit to the rear seat.
    const radarPos = (this.units.get('radar') as Unit).mesh.position
    const coneLen = radarPos.y - 0.3
    const cone = new THREE.ConeGeometry(0.75, coneLen, 40, 1, true)
    cone.translate(0, -coneLen / 2, 0)
    this.radarCone = new THREE.Mesh(
      cone,
      new THREE.MeshBasicMaterial({ color: 0x4cc9ff, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    )
    this.radarCone.position.copy(radarPos)
    this.group.add(this.radarCone)

    // Airflow particles from the dashboard vents to the rear cabin.
    const an = 260
    this.airSeed = new Float32Array(an * 3)
    for (let i = 0; i < an; i++) {
      this.airSeed[i * 3] = Math.random()
      this.airSeed[i * 3 + 1] = Math.random() - 0.5
      this.airSeed[i * 3 + 2] = Math.random() - 0.5
    }
    const ag = new THREE.BufferGeometry()
    ag.setAttribute('position', new THREE.BufferAttribute(new Float32Array(an * 3), 3))
    this.air = new THREE.Points(
      ag,
      new THREE.PointsMaterial({ size: 0.03, map: this.dot, color: 0x66c7ff, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }),
    )
    this.air.visible = false
    this.group.add(this.air)

    // Alarm rings on the ground.
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.96, 1, 96),
        new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
      )
      ring.rotation.x = -Math.PI / 2
      ring.position.y = 0.01
      this.rings.push(ring)
      this.group.add(ring)
    }

    // Emergency call beacon.
    const beam = new THREE.CylinderGeometry(0.03, 0.09, 4, 16, 1, true)
    beam.translate(0, 2, 0)
    this.beacon = new THREE.Mesh(
      beam,
      new THREE.MeshBasicMaterial({ color: 0xff2d55, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    )
    this.beacon.position.copy((this.units.get('telematics') as Unit).mesh.position)
    this.group.add(this.beacon)
    this.beaconLabel = makeLabel(1.2)
    this.beaconLabel.sprite.position.copy(this.beacon.position).add(new THREE.Vector3(0, 0.75, 0))
    this.beaconLabel.sprite.visible = false
    this.group.add(this.beaconLabel.sprite)

    this.blockLabel = makeLabel(1.2)
    this.blockLabel.sprite.position.copy(at(0, 1.0, 0.75))
    this.blockLabel.sprite.visible = false
    this.group.add(this.blockLabel.sprite)

    // Closed garage outline and its carbon monoxide haze.
    const gw = car.size.x + 1.6
    const gl = car.size.z + 1.8
    const gh = 2.5
    this.garage = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(gw, gh, gl, 4, 3, 6)),
      new THREE.LineBasicMaterial({ color: 0x8aa4bf, transparent: true, opacity: 0.35 }),
    )
    this.garage.position.y = gh / 2
    this.group.add(this.garage)
    this.coFog = new THREE.Mesh(
      new THREE.BoxGeometry(gw, gh, gl),
      new THREE.MeshBasicMaterial({ color: 0xff6a3d, transparent: true, opacity: 0, depthWrite: false, side: THREE.BackSide }),
    )
    this.coFog.position.y = gh / 2
    this.group.add(this.coFog)
  }

  /** Configures the scene for a session (vehicle type, place, occupant). */
  setSession(s: Session): void {
    this.session = s
    this.lastKey = ''
    const ice = s.header.vehicle === 1
    const power = this.units.get('power') as Unit
    power.name = ice ? 'Engine ECU · STM32' : 'Battery ECU · STM32'
    power.mesh.position.copy(ice ? this.car.at(0, 0.45, 0.78) : this.car.at(0, 0.12, -0.05))
    power.mesh.scale.set(ice ? 0.35 : 1, 1, ice ? 0.2 : 1)
    power.tag.set(ice ? 'Engine ECU' : 'Battery ECU', [], power.color)
    power.tag.sprite.position.copy(power.mesh.position).add(new THREE.Vector3(0, 0.12, 0))
    power.label.sprite.position.copy(power.mesh.position).add(new THREE.Vector3(0, 0.34, 0))
    power.wire = harness(power.mesh.position, (this.units.get('gateway') as Unit).mesh.position, 0)
    if (power.tube) {
      power.tube.geometry.dispose()
      power.tube.geometry = new THREE.TubeGeometry(power.wire as unknown as THREE.Curve<THREE.Vector3>, 64, 0.008, 6, false)
    }
    const enclosed = s.header.place === 2
    this.garage.visible = enclosed || s.header.place === 1
    this.coFog.visible = enclosed
    this.cloud.visible = s.header.occupant !== 0
  }

  /** Units that can be picked, for raycasting. */
  pickables(): THREE.Object3D[] {
    return [...this.units.values()].map((u) => u.mesh)
  }

  /** Marks a unit as selected (or none) and shows its label. */
  select(id: UnitId | null): void {
    this.selected = id
  }

  getSelected(): UnitId | null {
    return this.selected
  }

  private spawnPulse(path: THREE.CurvePath<THREE.Vector3>, color: number, reverse: boolean, then?: () => void): void {
    if (!path.curves.length) {
      then?.()
      return
    }
    const sprite = this.pool.pop() ?? new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
    ;(sprite.material as THREE.SpriteMaterial).color.setHex(color)
    sprite.scale.setScalar(0.09)
    sprite.renderOrder = 8
    sprite.visible = true
    this.group.add(sprite)
    const dur = Math.max(0.25, path.getLength() / 2.2)
    this.pulses.push({ sprite, path, t: 0, dur, reverse, then })
  }

  /** Sends a message from a unit up to QNX (through the gateway when on CAN). */
  private uplink(id: UnitId): void {
    const u = this.units.get(id) as Unit
    const gw = this.units.get('gateway') as Unit
    ;(u.activity = 1)
    this.spawnPulse(u.wire, 0xffc25a, false, () => {
      if (u.bus === 'can') {
        gw.activity = 1
        this.spawnPulse(gw.wire, 0x6dffb8, false, () => ((this.units.get('qnx') as Unit).activity = 1))
      } else (this.units.get('qnx') as Unit).activity = 1
    })
  }

  /** Sends a command from QNX down to a unit. */
  private downlink(id: UnitId): void {
    const u = this.units.get(id) as Unit
    const gw = this.units.get('gateway') as Unit
    ;(this.units.get('qnx') as Unit).activity = 1
    const deliver = () => {
      u.activity = 1
    }
    if (u.bus === 'can') {
      this.spawnPulse(gw.wire, 0x39ff9c, true, () => {
        gw.activity = 1
        this.spawnPulse(u.wire, 0x9dff6a, true, deliver)
      })
    } else this.spawnPulse(u.wire, 0x39ff9c, true, deliver)
  }

  /**
   * Updates the scene for the decision in force (`tick`) at animation time `time` (seconds, for visual motion)
   * after `dt` seconds of animation. `playing` controls message traffic.
   */
  update(tick: Tick, info: InfoState, time: number, dt: number, playing: boolean): void {
    const s = this.session
    const stage = tick.stage
    const lightsOn = (tick.bits & BIT.lights) !== 0
    const horn = (tick.bits & BIT.horn) !== 0
    const ecall = (tick.bits & BIT.ecall) !== 0
    const lost = (tick.interlocks & RADAR_LOST) !== 0

    // Message traffic: periodic sensor frames and commands on every decision change.
    if (playing) {
      this.sensorClock += dt
      if (this.sensorClock > 0.7) {
        this.sensorClock = 0
        if (!lost) this.uplink('radar')
        this.uplink('climate')
        this.uplink('power')
      }
      const key = `${tick.stage}|${tick.hvac}|${tick.setpoint}|${tick.windows}|${tick.bits & ~BIT.notify}`
      if (this.lastKey && key !== this.lastKey) {
        const [pStage, pHvac, pSet, pWin, pBits] = this.lastKey.split('|').map(Number)
        if (pHvac !== tick.hvac || pSet !== tick.setpoint) this.downlink('climate')
        if (pWin !== tick.windows || ((pBits ?? 0) & (BIT.horn | BIT.lights)) !== (tick.bits & (BIT.horn | BIT.lights))) this.downlink('body')
        if (pStage !== stage || ((pBits ?? 0) & BIT.ecall) !== (tick.bits & BIT.ecall)) this.downlink('telematics')
        if (((pBits ?? 0) & BIT.engine) !== (tick.bits & BIT.engine)) this.downlink('power')
      }
      this.lastKey = key
      if ((tick.bits & BIT.notify) !== 0 && Math.random() < dt * 2) this.downlink('telematics')
    }

    // Pulses along the harness.
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i] as Pulse
      p.t += dt / p.dur
      if (p.t >= 1) {
        p.sprite.visible = false
        this.group.remove(p.sprite)
        this.pool.push(p.sprite)
        this.pulses.splice(i, 1)
        p.then?.()
        continue
      }
      p.sprite.position.copy(p.path.getPointAt(p.reverse ? 1 - p.t : p.t))
    }

    // Units glow with activity; infotainment shows its fault state.
    for (const u of this.units.values()) {
      u.activity = Math.max(0, u.activity - dt * 1.8)
      let base = 0.55 + u.activity * 2.2
      if (u.id === 'qnx') base += 0.4 + 0.25 * Math.sin(time * 6)
      if (u.id === 'radar') {
        if (lost) {
          u.mat.emissive.set(Math.sin(time * 10) > 0 ? '#ff2d2d' : '#200000')
          base = 1.6
        } else u.mat.emissive.set(u.color)
      }
      if (u.id === 'infotainment') {
        if (info === 'crashed') {
          u.mat.emissive.set(Math.sin(time * 18) > 0 ? '#ff2d2d' : '#300000')
          base = 2
        } else if (info === 'hog') {
          u.mat.emissive.set('#ff9f1c')
          base = 1.2 + 0.8 * Math.abs(Math.sin(time * 9))
        } else u.mat.emissive.set(u.color)
      }
      u.mat.emissiveIntensity = base
      const sel = this.selected === u.id
      u.mesh.scale.setScalar(sel ? 1.15 + 0.05 * Math.sin(time * 5) : 1)
      if (u.id === 'power' && s?.header.vehicle === 1) u.mesh.scale.set(0.35, 1, 0.2)
      u.wireMat.opacity = 0.25 + u.activity * 0.6
      u.label.sprite.visible = sel
      u.tag.sprite.visible = !sel
      if (sel) u.label.set(u.name, describe(u.id, tick, s, info).slice(0, 5), u.color, u.id === 'infotainment' && info !== 'normal')
    }

    // Cabin heat.
    this.heat.uniforms.uTemp!.value = tick.cabin_c
    this.heat.uniforms.uTime!.value = time

    // Radar returns: breathing displacement and classification colour.
    const occ = s?.header.occupant ?? 0
    const cloudMat = this.cloud.material as THREE.PointsMaterial
    const detected = stage >= 1
    cloudMat.color.set(lost ? '#ff8a8a' : (tick.cls ?? occ) === 4 ? '#ffd166' : detected ? '#5dffb0' : '#d8f3ff')
    this.radarCone.visible = !lost
    const breath = occ === 4 ? 0.3 * Math.sin(time * 0.7) : Math.sin(time * ((tick.bpm || 30) / 60) * Math.PI * 2)
    const pos = this.cloud.geometry.getAttribute('position') as THREE.BufferAttribute
    const arr = pos.array as Float32Array
    for (let i = 0; i < arr.length; i += 3) {
      const jitter = (Math.random() - 0.5) * 0.008
      const chest = (this.cloudBase[i + 1] as number) < 0.2 ? 1 : 0.3
      arr[i] = (this.cloudBase[i] as number) * (1 + breath * 0.06 * chest) + jitter
      arr[i + 1] = (this.cloudBase[i + 1] as number) + jitter
      arr[i + 2] = (this.cloudBase[i + 2] as number) * (1 + breath * 0.09 * chest) + jitter
    }
    pos.needsUpdate = true
    const verdict = tick.cls ?? occ
    const occName = OCCUPANTS[verdict] ?? 'Unknown'
    const conf = tick.cls_conf !== undefined ? ` · ${tick.cls_conf} %` : ''
    const who = this.session?.header.source === 'wasm' ? 'Classifier' : 'QNX classifier'
    if (lost)
      this.occLabel.set('Cabin radar LOST', ['no frames since the ECU died', 'child assumed inside: rescue continues'], '#ff6b6b')
    else
      this.occLabel.set(
      verdict === 4 ? `${who}: object${conf}` : `${who}: ${occName.toLowerCase()}${conf}`,
      verdict === 4 ? ['no breathing rhythm', 'not a person: no rescue'] : [`breathing ${(tick.cls_bpm ?? tick.bpm).toFixed(0)}/min`, stage >= 2 ? 'alone in the car: CONFIRMED' : stage === 1 ? 'confirming…' : 'monitoring'],
      verdict === 4 ? '#ffd166' : '#5dffb0',
    )
    this.radarCone.rotation.y = time * 1.4
    ;(this.radarCone.material as THREE.MeshBasicMaterial).opacity = 0.04 + 0.04 * (0.5 + 0.5 * Math.sin(time * 3))

    // Airflow.
    const hvacOn = tick.hvac !== 0
    this.air.visible = hvacOn
    if (hvacOn) {
      const am = this.air.material as THREE.PointsMaterial
      am.color.set(tick.hvac === 2 ? '#5ab8ff' : tick.hvac === 3 ? '#ff7a45' : '#dfe8f0')
      const ap = this.air.geometry.getAttribute('position') as THREE.BufferAttribute
      const a = ap.array as Float32Array
      const from = this.car.at(0, 0.6, 0.38)
      const to = this.seat.clone().add(new THREE.Vector3(-0.2, 0.15, 0))
      const speed = tick.hvac === 1 ? 0.25 : 0.45
      for (let i = 0; i < a.length; i += 3) {
        const k = ((this.airSeed[i] as number) + time * speed) % 1
        const spread = 0.15 + k * 0.55
        a[i] = from.x + (to.x - from.x) * k + (this.airSeed[i + 1] as number) * spread
        a[i + 1] = from.y + (to.y - from.y) * k + Math.sin(k * 6 + i) * 0.03
        a[i + 2] = from.z + (to.z - from.z) * k + (this.airSeed[i + 2] as number) * spread * 0.6
      }
      ap.needsUpdate = true
    }

    // Lights and horn.
    const blink = lightsOn && Math.sin(time * 7.5) > 0 ? 1 : 0
    this.car.headlights.uniforms.uFlash!.value = blink
    this.car.taillights.uniforms.uFlash!.value = blink
    this.rings.forEach((r, i) => {
      const m = r.material as THREE.MeshBasicMaterial
      if (!horn && stage < 3) {
        m.opacity = 0
        return
      }
      const k = ((time * 0.6 + i / 3) % 1)
      r.scale.setScalar(1.6 + k * 3.2)
      m.opacity = (1 - k) * (horn ? 0.7 : 0.35)
    })

    // Windows.
    const drop = ((tick.ecu?.window ?? tick.windows) / 100) * this.car.size.y * 0.32
    for (const w of this.car.windows) w.mesh.position.y = w.baseY - drop * w.unitsPerMetre

    // Emergency call beacon.
    const bm = this.beacon.material as THREE.MeshBasicMaterial
    bm.opacity = ecall ? 0.35 + 0.25 * Math.sin(time * 6) : 0
    this.beaconLabel.sprite.visible = ecall
    if (ecall) this.beaconLabel.set('EMERGENCY CALL 112', ['location + cabin data sent', REASONS[tick.reason] ?? ''], '#ff2d55', true)

    // Interlocks that blocked an action.
    const blocked = interlockTexts(tick.interlocks).filter((t) => !t.startsWith('Not a person'))
    this.blockLabel.sprite.visible = blocked.length > 0 && stage >= 2
    if (blocked.length) this.blockLabel.set('SAFETY INTERLOCK', blocked.slice(0, 2), '#ff3b30', true)

    // Carbon monoxide haze in a closed garage.
    if (this.coFog.visible) (this.coFog.material as THREE.MeshBasicMaterial).opacity = Math.min(0.25, Math.max(0, (tick.co_ppm - 2) / 200))
    ;(this.ground.material as THREE.MeshBasicMaterial).color.set(stage >= 4 ? 0x3a0d14 : stage >= 2 ? 0x2e2410 : 0x0a3550)
  }
}

/** Live lines for a unit's inspector, from the decision in force and what the ECUs reported on the bus. */
export function describe(id: UnitId, t: Tick, s: Session | null, info: InfoState): string[] {
  const ice = s?.header.vehicle === 1
  const e = t.ecu
  const can = (frameId: string, hex: string | undefined) => (hex ? `CAN ${frameId} ${hex.slice(0, 16)}…` : '')
  const lines = (...xs: string[]) => xs.filter((x) => x.length > 0)
  switch (id) {
    case 'qnx':
      if (s?.header.source === 'wasm')
        return lines(
          `stage    ${STAGES[t.stage] ?? t.stage}`,
          `decision ${REASONS[t.reason] ?? t.reason}`,
          `harm in  ${t.mth >= 999 ? '—' : `${t.mth.toFixed(0)} min`}`,
          'running  core/arbiter.c as WebAssembly, in your browser',
          'timing   measured only on QNX (see the recorded runs)',
        )
      return lines(
        `stage    ${STAGES[t.stage] ?? t.stage}`,
        `decision ${REASONS[t.reason] ?? t.reason}`,
        `harm in  ${t.mth >= 999 ? '—' : `${t.mth.toFixed(0)} min`}`,
        `tick     ${(t.period_us / 1000).toFixed(0)} ms · jitter ${(t.late_us / 1000).toFixed(2)} ms`,
        `misses   ${s ? s.missesInSession : 0} · worst ${s ? (s.worstLateUs / 1000).toFixed(1) : '—'} ms`,
        t.cls_us !== undefined ? `classify ${t.cls_us} µs (MsgSend → classifierd)` : `exec     ${t.exec_us} µs`,
      )
    case 'gateway':
      return lines('CAN FD ↔ central computer link', e ? `bus      ${e.frames} frames so far` : 'frames 20/s · reports 20/s', 'builds every QNX frame from ECU data')
    case 'radar':
      if ((t.interlocks & RADAR_LOST) !== 0)
        return lines(
          'status   SILENT · no frames on the bus',
          'gateway  flags the radar as lost after 10 cycles',
          'QNX      keeps the rescue going: child assumed inside',
          e ? `last     window #${e.radar_seq}` : '',
        )
      return lines(
        `verdict  ${OCCUPANTS[t.cls ?? s?.header.occupant ?? 0] ?? '?'}${t.cls_conf !== undefined ? ` (${t.cls_conf} %)` : ''}`,
        `breath   ${(t.cls_bpm ?? t.bpm).toFixed(0)}/min · rhythm ${t.cls_per ?? '—'} %`,
        `motion   ${(t.cls_rms ?? t.motion_mm).toFixed(2)} mm rms`,
        e ? `window   #${e.radar_seq} validated by the ECU` : 'rate     20 frames/s',
        can('0x121', e?.x121),
      )
    case 'climate':
      return lines(
        `cabin    ${t.cabin_c.toFixed(1)} °C · outside ${s?.header.outside_c.toFixed(0) ?? '?'} °C`,
        `command  ${HVAC[t.hvac] ?? t.hvac}${t.hvac >= 2 ? ` → ${t.setpoint.toFixed(0)} °C` : ''}`,
        e ? `actuator compressor ${e.duty} % · fan ${e.fan} %` : '',
        `lasts    ${t.energy_min >= 999 ? '—' : `${t.energy_min.toFixed(0)} min`}`,
        can('0x210', e?.x210),
      )
    case 'body':
      return lines(
        `horn     ${(t.bits & BIT.horn) !== 0 ? 'SOUNDING (0.5 s pattern)' : 'off'}`,
        `lights   ${(t.bits & BIT.lights) !== 0 ? 'HAZARD FLASHING' : 'off'}`,
        `windows  ${e ? `${e.window} % (motor)` : `${t.windows} %`} · target ${t.windows} %`,
        e ? `phone    ${e.notes} notifications · eCall ${e.ecall ? 'ACTIVE' : 'standby'}` : '',
        can('0x311', e?.x311),
      )
    case 'power':
      return ice
        ? lines(`fuel     ${t.soc.toFixed(1)} % · CO ${t.co_ppm.toFixed(0)} ppm`, `engine   ${e ? (e.engine ? 'RUNNING' : 'off') : (t.bits & BIT.engine) !== 0 ? 'RUNNING' : 'off'}`, e?.refused ? 'ECU refused a start (own interlock)' : '', ...interlockTexts(t.interlocks).filter((x) => x.startsWith('Engine')), can('0x410', e?.x410))
        : lines(`charge   ${t.soc.toFixed(1)} %`, 'reserve  8 % kept for eCall', `climate  ${t.energy_min >= 999 ? '—' : `${t.energy_min.toFixed(0)} min left`}`, can('0x410', e?.x410))
    case 'telematics':
      return lines(`phone    ${e ? `${e.notes} pushes to the carer` : t.stage >= 2 ? 'carer notified' : '—'}`, `eCall    ${(t.bits & BIT.ecall) !== 0 ? 'CALL ACTIVE (112)' : 'standby'}`, 'modem on the body ECU')
    case 'infotainment':
      return [
        `state    ${info === 'crashed' ? 'CRASHED → restarted by lifelined' : info === 'hog' ? 'CPU SATURATED (fault injected)' : 'normal'}`,
        'priority 20 (arbiter runs at 60)',
        'isolated: cannot delay the rescue',
      ]
  }
}
