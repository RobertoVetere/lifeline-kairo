/** X-ray look: fresnel shells for the car, a heat volume for the cabin and glowing parts for the electronics. */
import * as THREE from 'three'

/** Edge-lit translucent shell (the classic automotive "X-ray" body). */
export function xrayMaterial(color: THREE.ColorRepresentation, strength = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uStrength: { value: strength },
      uFlash: { value: 0 },
      uFlashColor: { value: new THREE.Color('#ffb020') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uFlash;
      uniform vec3 uFlashColor;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float edge = pow(f, 2.6);
        vec3 c = mix(uColor, uFlashColor, uFlash);
        float a = clamp((0.035 + edge * 0.85) * uStrength + uFlash * 0.35, 0.0, 1.0);
        gl_FragColor = vec4(c * (0.35 + edge * 1.6 + uFlash), a);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  })
}

/** Cabin air volume coloured by temperature, with a slow shimmer. */
export function heatMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTemp: { value: 30 },
      uTime: { value: 0 },
      uMin: { value: new THREE.Vector3() },
      uMax: { value: new THREE.Vector3(1, 1, 1) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vP;
      void main() {
        vP = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTemp;
      uniform float uTime;
      uniform vec3 uMin;
      uniform vec3 uMax;
      varying vec3 vP;
      vec3 ramp(float t) {
        vec3 cold = vec3(0.10, 0.55, 1.00);
        vec3 ok = vec3(0.10, 0.95, 0.60);
        vec3 warm = vec3(1.00, 0.62, 0.10);
        vec3 hot = vec3(1.00, 0.12, 0.10);
        if (t < 24.0) return mix(cold, ok, smoothstep(16.0, 24.0, t));
        if (t < 32.0) return mix(ok, warm, smoothstep(24.0, 32.0, t));
        return mix(warm, hot, smoothstep(32.0, 40.0, t));
      }
      void main() {
        vec3 n = (vP - uMin) / max(uMax - uMin, vec3(0.001));
        float rise = n.y;
        float wave = 0.5 + 0.5 * sin(n.x * 9.0 + n.z * 7.0 + uTime * 1.7 + rise * 6.0);
        float hot = smoothstep(24.0, 40.0, uTemp);
        float a = (0.05 + 0.22 * hot) * (0.55 + 0.45 * wave) * (0.6 + 0.4 * rise);
        gl_FragColor = vec4(ramp(uTemp) * (0.9 + 0.3 * wave), a);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  })
}

/** Solid glowing material for electronic units (brightness driven by activity). */
export function unitMaterial(color: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color).multiplyScalar(0.25),
    emissive: new THREE.Color(color),
    emissiveIntensity: 0.6,
    metalness: 0.4,
    roughness: 0.35,
  })
}

/** Soft round sprite texture for particles and pulses. */
export function dotTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d') as CanvasRenderingContext2D
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Temperature to a CSS colour (same ramp as the heat volume). */
export function tempColor(t: number): string {
  if (t < 24) return '#3aa0ff'
  if (t < 30) return '#2ee6a0'
  if (t < 35) return '#ffb020'
  return '#ff3b30'
}
