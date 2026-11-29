/**
 * Loads the car model, turns it into an X-ray shell and builds a car-aligned frame:
 * +Z towards the front, +X towards the passenger side, Y up, origin on the ground under the car's centre.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { xrayMaterial } from './materials.ts'

/** The car once loaded and aligned. */
export type CarRig = {
  root: THREE.Group
  size: THREE.Vector3
  /** Point from normalised car coordinates: x,z in -1..1 (half width/length), y in 0..1 (height). */
  at: (x: number, y: number, z: number) => THREE.Vector3
  windows: Array<{ mesh: THREE.Object3D; baseY: number; unitsPerMetre: number }>
  headlights: THREE.ShaderMaterial
  taillights: THREE.ShaderMaterial
  shell: THREE.ShaderMaterial[]
}

const CAR_LENGTH_M = 5.0 /* a family minivan */

function categorize(name: string): 'glass' | 'light-front' | 'light-rear' | 'interior' | 'mechanical' | 'body' {
  const n = name.toLowerCase()
  if (n.includes('headlight')) return 'light-front'
  if (n.includes('taillight') || n.includes('brakelight') || n.includes('turnsignal')) return 'light-rear'
  if (n.includes('window') || n.includes('windshield') || n.includes('glass') || n.includes('rearwindow')) return 'glass'
  if (n.startsWith('interior')) return 'interior'
  if (/(engine|wheel|tire|rim|brake|disc|underside|mechanical|axle|suspension)/.test(n)) return 'mechanical'
  return 'body'
}

function centerOf(root: THREE.Object3D, test: (name: string) => boolean): THREE.Vector3 | undefined {
  const box = new THREE.Box3()
  let found = false
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && test(o.name.toLowerCase())) {
      box.expandByObject(o)
      found = true
    }
  })
  return found ? box.getCenter(new THREE.Vector3()) : undefined
}

/** Loads and aligns the car; never throws on a missing part, it just skips it. */
export async function loadCar(url: string): Promise<CarRig> {
  const gltf = await new GLTFLoader().loadAsync(url)
  const model = gltf.scene
  model.updateMatrixWorld(true)

  // Orientation from the lights: headlights mark the front.
  const front = centerOf(model, (n) => n.includes('headlight'))
  const rear = centerOf(model, (n) => n.includes('taillight'))
  const pivot = new THREE.Group()
  pivot.add(model)
  if (front && rear) {
    const dir = front.clone().sub(rear)
    dir.y = 0
    dir.normalize()
    pivot.rotation.y = Math.atan2(dir.x, dir.z) * -1
  }
  pivot.updateMatrixWorld(true)
  let box = new THREE.Box3().setFromObject(pivot)
  const len = box.max.z - box.min.z
  pivot.scale.setScalar(CAR_LENGTH_M / Math.max(len, 0.001))
  pivot.updateMatrixWorld(true)
  box = new THREE.Box3().setFromObject(pivot)
  const center = box.getCenter(new THREE.Vector3())
  pivot.position.set(-center.x, -box.min.y, -center.z)

  const root = new THREE.Group()
  root.name = 'car'
  root.add(pivot)
  root.updateMatrixWorld(true)
  box = new THREE.Box3().setFromObject(root)
  const size = box.getSize(new THREE.Vector3())

  const body = xrayMaterial('#36d8ff', 1)
  const glass = xrayMaterial('#7fe9ff', 0.45)
  const interior = xrayMaterial('#2aa7c9', 0.5)
  const mech = xrayMaterial('#2f6cff', 0.4)
  const headlights = xrayMaterial('#bfefff', 0.9)
  const taillights = xrayMaterial('#ff5a5a', 0.7)
  taillights.uniforms.uFlashColor!.value = new THREE.Color('#ffa21a')

  const windows: CarRig['windows'] = []
  model.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const cat = categorize(o.name)
    mesh.material =
      cat === 'glass' ? glass : cat === 'interior' ? interior : cat === 'mechanical' ? mech
        : cat === 'light-front' ? headlights : cat === 'light-rear' ? taillights : body
    mesh.renderOrder = cat === 'glass' ? 3 : 2
    const n = o.name.toLowerCase()
    if (cat === 'glass' && n.includes('door') && n.includes('window')) {
      const ws = o.parent ? o.parent.getWorldScale(new THREE.Vector3()).y : 1
      windows.push({ mesh: o, baseY: o.position.y, unitsPerMetre: 1 / Math.max(ws, 1e-6) })
    }
  })

  const at = (x: number, y: number, z: number): THREE.Vector3 =>
    new THREE.Vector3((x * size.x) / 2, y * size.y, (z * size.z) / 2)

  return { root, size, at, windows, headlights, taillights, shell: [body, glass, interior, mech] }
}
