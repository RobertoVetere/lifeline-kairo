/** Text labels drawn on a canvas and shown as camera-facing sprites (they work the same in the browser and XR). */
import * as THREE from 'three'

export type Label = {
  sprite: THREE.Sprite
  set: (title: string, lines: string[], accent: string, alert?: boolean) => void
}

/** Creates a label `widthM` metres wide. */
export function makeLabel(widthM = 0.62): Label {
  const canvas = document.createElement('canvas')
  canvas.width = 700
  canvas.height = 240
  const g = canvas.getContext('2d') as CanvasRenderingContext2D
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.set(widthM, (widthM * canvas.height) / canvas.width, 1)
  sprite.renderOrder = 20
  let last = ''

  const set = (title: string, lines: string[], accent: string, alert = false): void => {
    const key = `${title}|${lines.join('|')}|${accent}|${alert}`
    if (key === last) return
    last = key
    g.clearRect(0, 0, canvas.width, canvas.height)
    const h = lines.length ? 44 + lines.length * 34 : 52
    g.fillStyle = alert ? 'rgba(60,8,10,0.82)' : 'rgba(6,14,26,0.78)'
    g.strokeStyle = accent
    g.lineWidth = 3
    g.beginPath()
    g.roundRect(4, 4, canvas.width - 8, h, 14)
    g.fill()
    g.stroke()
    g.fillStyle = accent
    g.fillRect(4, 4, 8, h)
    g.font = '600 30px Inter, system-ui, sans-serif'
    g.fillStyle = '#ffffff'
    g.fillText(title, 24, 38)
    g.font = '400 26px "JetBrains Mono", ui-monospace, monospace'
    g.fillStyle = '#b9d7ea'
    lines.forEach((l, i) => g.fillText(l, 24, 74 + i * 34))
    tex.needsUpdate = true
  }
  return { sprite, set }
}
