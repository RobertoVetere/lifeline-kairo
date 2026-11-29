/**
 * Floating panel for XR (no DOM inside a headset): status, QNX timing, the selected component and buttons.
 * Drawn on a canvas; button hits are resolved from the ray's UV on the panel.
 */
import * as THREE from 'three'
import type { SandboxOptions } from './sandbox.ts'
import { BIT, HVAC, OCCUPANTS, PLACES, REASONS, STAGES, VEHICLES, formatClock, type Session, type Tick } from './session.ts'
import { tempColor } from './twin/materials.ts'
import { describe, type InfoState, type UnitId } from './twin/rig.ts'

export type PanelButton =
  | 'play' | 'speed' | 'next' | 'scale' | 'sandbox'
  | 'temp-' | 'temp+' | 'soc-' | 'soc+' | 'vehicle' | 'place' | 'occupant'

type Rect = { id: PanelButton; x: number; y: number; w: number; h: number }

/** Occupant order when cycling with the headset (same choices as the browser panel). */
const OCCUPANT_CYCLE = [1, 3, 2, 4, 0]

/** Applies a sandbox control to the options; returns false for buttons that are not sandbox controls. */
export function applySandboxButton(o: SandboxOptions, b: PanelButton): boolean {
  if (b === 'temp-') o.outsideC = Math.max(-20, o.outsideC - 5)
  else if (b === 'temp+') o.outsideC = Math.min(50, o.outsideC + 5)
  else if (b === 'soc-') o.socPct = Math.max(0, o.socPct - 10)
  else if (b === 'soc+') o.socPct = Math.min(100, o.socPct + 10)
  else if (b === 'vehicle') o.vehicle = o.vehicle === 1 ? 0 : 1
  else if (b === 'place') o.place = (o.place + 1) % 3
  else if (b === 'occupant') o.occupant = OCCUPANT_CYCLE[(OCCUPANT_CYCLE.indexOf(o.occupant) + 1) % OCCUPANT_CYCLE.length] ?? 1
  else return false
  return true
}

/** The XR panel mesh and its drawing. */
export class XRPanel {
  readonly mesh: THREE.Mesh
  private readonly canvas = document.createElement('canvas')
  private readonly g: CanvasRenderingContext2D
  private readonly tex: THREE.CanvasTexture
  private last = ''
  private rects: Rect[] = []
  /** Options of the visitor's situation while the sandbox is open, null when replaying recorded runs. */
  sandbox: SandboxOptions | null = null

  constructor(widthM = 1.3) {
    this.canvas.width = 1024
    this.canvas.height = 720
    this.g = this.canvas.getContext('2d') as CanvasRenderingContext2D
    this.tex = new THREE.CanvasTexture(this.canvas)
    this.tex.colorSpace = THREE.SRGBColorSpace
    this.tex.anisotropy = 8
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(widthM, (widthM * 720) / 1024),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, side: THREE.DoubleSide }),
    )
    this.mesh.renderOrder = 30
    this.mesh.visible = false
  }

  /** Which button (if any) is at a UV point of the panel. */
  hit(uv: THREE.Vector2): PanelButton | null {
    const x = uv.x * 1024
    const y = (1 - uv.y) * 720
    return this.rects.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)?.id ?? null
  }

  private button(id: PanelButton, label: string, x: number, y: number, w: number, h: number, on = false): void {
    const g = this.g
    g.fillStyle = on ? 'rgba(255,176,32,0.22)' : 'rgba(255,255,255,0.07)'
    g.strokeStyle = on ? 'rgba(255,176,32,0.9)' : 'rgba(57,255,156,0.6)'
    g.lineWidth = 3
    g.beginPath()
    g.roundRect(x, y, w, h, 14)
    g.fill()
    g.stroke()
    g.fillStyle = '#fff'
    g.font = '600 24px Inter, system-ui, sans-serif'
    const tw = g.measureText(label).width
    g.fillText(label, x + (w - tw) / 2, y + h / 2 + 9)
    this.rects.push({ id, x, y, w, h })
  }

  private drawSandbox(): void {
    const o = this.sandbox as SandboxOptions
    const g = this.g
    g.fillStyle = '#ffd27a'
    g.font = '600 22px Inter, system-ui, sans-serif'
    g.fillText('TRY TO BREAK IT · the same C core as QNX, in WebAssembly', 28, 422)
    const row = (y: number, label: string, value: string, minus: PanelButton | null, plus: PanelButton) => {
      g.fillStyle = '#8fb0c8'
      g.font = '22px Inter, system-ui, sans-serif'
      g.fillText(label, 28, y + 36)
      g.fillStyle = '#fff'
      g.font = '700 28px Inter, system-ui, sans-serif'
      g.fillText(value, 250, y + 38)
      if (minus) this.button(minus, '−', 560, y, 90, 52)
      this.button(plus, minus ? '+' : 'Change', minus ? 670 : 560, y, minus ? 90 : 200, 52)
    }
    row(440, 'Outside', `${o.outsideC} °C`, 'temp-', 'temp+')
    row(476 + 18, o.vehicle === 1 ? 'Fuel' : 'Battery', `${o.socPct} %`, 'soc-', 'soc+')
    row(530 + 18, 'Car', VEHICLES[o.vehicle] ?? '', null, 'vehicle')
    const half = (y: number, x: number, label: string, value: string, id: PanelButton) => {
      g.fillStyle = '#8fb0c8'
      g.font = '22px Inter, system-ui, sans-serif'
      g.fillText(label, x, y + 36)
      this.button(id, value, x + 110, y, 250, 52)
    }
    half(574 - 10 + 18, 28, 'Place', PLACES[o.place] ?? '', 'place')
    half(574 - 10 + 18, 520, 'Inside', o.occupant === 4 ? 'Bag' : OCCUPANTS[o.occupant] ?? '', 'occupant')
  }

  /** Redraws when the content changes. */
  render(t: Tick, s: Session, ms: number, speed: number, selected: UnitId | null, info: InfoState): void {
    const sb = s.header.source === 'wasm' ? this.sandbox : null
    const key = `${t.tick}|${speed}|${selected}|${info}|${Math.floor(ms / 1000)}|${sb ? JSON.stringify(sb) : ''}`
    if (key === this.last) return
    this.last = key
    const g = this.g
    this.rects = []
    g.clearRect(0, 0, 1024, 720)
    g.fillStyle = 'rgba(6,12,22,0.88)'
    g.strokeStyle = 'rgba(120,200,255,0.4)'
    g.lineWidth = 3
    g.beginPath()
    g.roundRect(4, 4, 1016, 712, 24)
    g.fill()
    g.stroke()
    g.fillStyle = '#fff'
    g.font = '700 34px Inter, system-ui, sans-serif'
    g.fillText('LIFELINE · QNX OS 8.0', 28, 54)
    g.fillStyle = '#8fb0c8'
    g.font = '24px Inter, system-ui, sans-serif'
    g.fillText(`${s.header.title}   ${formatClock(ms)} / ${formatClock(s.durationMs)}   ${speed}×`, 28, 90)

    STAGES.forEach((name, i) => {
      const y = 140 + i * 44
      g.fillStyle = i === t.stage ? (i === 4 ? '#ff2d55' : '#ffb020') : i < t.stage ? '#39ff9c' : '#33465a'
      g.beginPath()
      g.arc(42, y - 8, 10, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = i <= t.stage ? '#fff' : '#6f8aa0'
      g.font = `${i === t.stage ? 700 : 400} 26px Inter, system-ui, sans-serif`
      g.fillText(name, 66, y)
    })
    g.fillStyle = '#fff'
    g.font = '600 25px Inter, system-ui, sans-serif'
    g.fillText(REASONS[t.reason] ?? '', 28, 390)

    const col = (x: number, y: number, k: string, v: string, c = '#e8f4ff') => {
      g.fillStyle = '#8fb0c8'
      g.font = '20px Inter, system-ui, sans-serif'
      g.fillText(k, x, y)
      g.fillStyle = c
      g.font = '700 32px Inter, system-ui, sans-serif'
      g.fillText(v, x, y + 36)
    }
    col(420, 140, 'CABIN', `${t.cabin_c.toFixed(1)} °C`, tempColor(t.cabin_c))
    col(640, 140, 'HARM IN', t.mth >= 999 ? '—' : `${t.mth.toFixed(0)} min`, t.mth < 15 ? '#ff3b30' : '#e8f4ff')
    col(840, 140, 'CLIMATE', HVAC[t.hvac] ?? '—', t.hvac ? '#5ab8ff' : '#8fb0c8')
    if (!sb) {
      col(420, 230, 'WAKE-UP', `${(t.late_us / 1000).toFixed(2)} ms`, '#39ff9c')
      col(640, 230, 'MISSES', String(s.missesInSession), '#39ff9c')
    } else col(420, 230, vehicleLabel(s), `${t.soc.toFixed(0)} %`)
    col(840, 230, 'eCALL', (t.bits & BIT.ecall) !== 0 ? '112' : 'standby', (t.bits & BIT.ecall) !== 0 ? '#ff2d55' : '#8fb0c8')
    if (!sb) {
      g.fillStyle = info === 'normal' ? '#39ff9c' : '#ff3b30'
      g.font = '22px Inter, system-ui, sans-serif'
      g.fillText(info === 'crashed' ? 'Infotainment crashed → restarted · rescue unaffected' : info === 'hog' ? 'Infotainment saturating CPU · rescue unaffected' : 'Infotainment normal', 420, 330)
      g.font = '22px ui-monospace, Menlo, monospace'
      g.fillStyle = '#cfe6f7'
      const lines = selected ? describe(selected, t, s, info).slice(0, 5) : ['Point and pinch a component to inspect it.']
      lines.forEach((l, i) => g.fillText(l, 28, 440 + i * 32))
    } else this.drawSandbox()

    this.button('play', 'Play / pause', 24, 640, 180, 62)
    this.button('speed', `Speed ${speed}×`, 214, 640, 180, 62)
    this.button('next', sb ? 'Recorded runs' : 'Next scenario', 404, 640, 200, 62)
    this.button('sandbox', 'Try to break it', 614, 640, 200, 62, sb !== null)
    this.button('scale', 'Size', 824, 640, 176, 62)
    this.tex.needsUpdate = true
  }
}

function vehicleLabel(s: Session): string {
  return s.header.vehicle === 1 ? 'FUEL' : 'BATTERY'
}
