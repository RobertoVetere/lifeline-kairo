/**
 * Floating panel for XR (no DOM inside a headset): status, QNX timing, the selected component and buttons.
 * Drawn on a canvas; button hits are resolved from the ray's UV on the panel.
 */
import * as THREE from 'three'
import { BIT, HVAC, REASONS, STAGES, formatClock, type Session, type Tick } from './session.ts'
import { tempColor } from './twin/materials.ts'
import { describe, type InfoState, type UnitId } from './twin/rig.ts'

export type PanelButton = 'play' | 'speed' | 'next' | 'scale' | 'crash'
const BUTTONS: Array<{ id: PanelButton; label: string }> = [
  { id: 'play', label: 'Play / pause' },
  { id: 'speed', label: 'Speed' },
  { id: 'next', label: 'Next scenario' },
  { id: 'scale', label: 'Real size / table' },
]

/** The XR panel mesh and its drawing. */
export class XRPanel {
  readonly mesh: THREE.Mesh
  private readonly canvas = document.createElement('canvas')
  private readonly g: CanvasRenderingContext2D
  private readonly tex: THREE.CanvasTexture
  private last = ''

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
    if (y < 630 || y > 700) return null
    const i = Math.floor((x - 24) / 245)
    return BUTTONS[i]?.id ?? null
  }

  /** Redraws when the content changes. */
  render(t: Tick, s: Session, ms: number, speed: number, selected: UnitId | null, info: InfoState): void {
    const key = `${t.tick}|${speed}|${selected}|${info}|${Math.floor(ms / 1000)}`
    if (key === this.last) return
    this.last = key
    const g = this.g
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
    col(420, 230, 'WAKE-UP', `${(t.late_us / 1000).toFixed(2)} ms`, '#39ff9c')
    col(640, 230, 'MISSES', String(s.missesInSession), '#39ff9c')
    col(840, 230, 'eCALL', (t.bits & BIT.ecall) !== 0 ? '112' : 'standby', (t.bits & BIT.ecall) !== 0 ? '#ff2d55' : '#8fb0c8')
    g.fillStyle = info === 'normal' ? '#39ff9c' : '#ff3b30'
    g.font = '22px Inter, system-ui, sans-serif'
    g.fillText(info === 'crashed' ? 'Infotainment crashed → restarted · rescue unaffected' : info === 'hog' ? 'Infotainment saturating CPU · rescue unaffected' : 'Infotainment normal', 420, 330)

    g.font = '22px ui-monospace, Menlo, monospace'
    g.fillStyle = '#cfe6f7'
    const lines = selected ? describe(selected, t, s, info).slice(0, 5) : ['Point and pinch a component to inspect it.']
    lines.forEach((l, i) => g.fillText(l, 28, 440 + i * 32))

    BUTTONS.forEach((b, i) => {
      const x = 24 + i * 245
      g.fillStyle = 'rgba(255,255,255,0.07)'
      g.strokeStyle = 'rgba(57,255,156,0.6)'
      g.beginPath()
      g.roundRect(x, 632, 228, 66, 14)
      g.fill()
      g.stroke()
      g.fillStyle = '#fff'
      g.font = '600 24px Inter, system-ui, sans-serif'
      g.fillText(b.label, x + 18, 675)
    })
    this.tex.needsUpdate = true
  }
}
