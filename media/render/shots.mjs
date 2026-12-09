// Shots of the Lifeline twin for the demo video, rendered frame by frame by frames.mjs.
// Times are video seconds from media/edit.json; scenario times (sim) are seconds in the recorded QNX session.
const BASE = process.env.TWIN_URL ?? 'http://localhost:4173'

// ---------- keyframe helpers ----------
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2) // easeInOutCubic
const lerp = (a, b, k) => a + (b - a) * k
/** Eased track: keys [[t, value], ...]; value is a number or an object of numbers. Holds outside the range. */
function track(keys, easing = ease) {
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1]
    for (let i = 1; i < keys.length; i++) {
      const [t1, v1] = keys[i]
      const [t0, v0] = keys[i - 1]
      if (t <= t1) {
        const k = easing((t - t0) / (t1 - t0))
        if (typeof v0 === 'number') return lerp(v0, v1, k)
        const o = {}
        for (const key of Object.keys(v0)) o[key] = lerp(v0[key], v1[key] ?? v0[key], k)
        return o
      }
    }
    return keys[keys.length - 1][1]
  }
}
const linear = (keys) => track(keys, (x) => x)
/** Last value whose key time is <= t (for discrete states such as the selected unit). */
const step = (keys) => (t) => {
  let v = keys[0][1]
  for (const [k, x] of keys) if (t >= k) v = x
  return v
}
const rad = (d) => (d * Math.PI) / 180
function cameraOf(c) {
  const d = c.dist, el = rad(c.el), az = rad(c.az)
  return {
    pos: [c.tx + d * Math.sin(az) * Math.cos(el), c.ty + d * Math.sin(el), c.tz + d * Math.cos(az) * Math.cos(el)],
    target: [c.tx, c.ty, c.tz],
    fov: c.fov ?? 45,
  }
}
const cam = (az, el, dist, [tx, ty, tz], fov = 45) => ({ az, el, dist, tx, ty, tz, fov })

// Unit centres in the twin (from __capture.unitCenter).
const U = {
  qnx: [0, 0.62, -1.55], gateway: [0.31, 0.52, 0.83], radar: [0, 1.63, -0.2], climate: [0, 0.89, 1.05],
  body: [-0.7, 0.55, 0.9], power: [0, 0.21, -0.13], telematics: [0, 1.55, 0.8], infotainment: [0.2, 1.07, 1.15],
  car: [0, 0.6, 0], child: [0.47, 0.85, -0.75],
}

/**
 * A replay shot: the scenario plays with its clock mapped from video time (sim), the camera follows `camera`,
 * `select` picks the inspected unit, and `zoom` is a 2D push-in on the whole screen (x, y = point, s = scale).
 */
function replay({ scenario, start, end, sim, camera, select, zoom, hud = true }) {
  const simAt = linear(sim)
  const camAt = track(camera)
  const selAt = step(select ?? [[start, null]])
  const zoomAt = zoom ? track(zoom) : () => ({ x: 960, y: 540, s: 1 })
  let lastSel, lastZoom = ''
  return {
    url: `${BASE}/?scenario=${scenario}&t=${sim[0][1]}&paused&capture`,
    seconds: end - start,
    async setup(page) {
      await page.evaluate((h) => window.__capture.hud(h), hud)
      lastSel = undefined
    },
    async frame(page, f, fps) {
      const t = start + f / fps
      const s0 = simAt(t), s1 = simAt(t + 1 / fps)
      const c = cameraOf(camAt(t))
      const sel = selAt(t)
      const z = zoomAt(t)
      const zs = `${z.x.toFixed(1)},${z.y.toFixed(1)},${z.s.toFixed(4)}`
      await page.evaluate(
        ([ms, rate, c, sel, changeSel, z, changeZoom]) => {
          const k = window.__capture
          k.setPlaying(true)
          k.setSpeed(rate)
          k.setMs(ms)
          k.setCamera(c.pos, c.target, c.fov)
          if (changeSel) k.select(sel)
          if (changeZoom) {
            const r = document.documentElement.style
            r.transformOrigin = `${z[0]}px ${z[1]}px`
            r.transform = z[2] === 1 ? '' : `scale(${z[2]})`
          }
        },
        [s0 * 1000, (s1 - s0) * fps, c, sel, sel !== lastSel, zs.split(',').map(Number), zs !== lastZoom],
      )
      lastSel = sel
      lastZoom = zs
    },
  }
}

const shots = {}

// 0:00 to 0:14.6 — opening, no HUD: the car in the dark, the child breathing under the radar.
shots.open = replay({
  scenario: 'ev-street', start: 0, end: 14.64, hud: false,
  sim: [[0, 2], [14.64, 16.6]],
  camera: [
    [0, cam(78, 6, 7.4, [0, 0.7, 0])],
    [7.5, cam(48, 13, 6.2, [0, 0.8, -0.1])],
    [14.64, cam(24, 22, 3.6, U.child)],
  ],
})

// 0:48.8 to 1:20.6 — EV in the street: detection, carer, cooling, alarm; then the infotainment hog and crash.
shots.ev = replay({
  scenario: 'ev-street', start: 48.8, end: 80.6,
  sim: [[48.8, 0], [49.8, 1], [53.8, 5], [56.5, 12], [58.8, 17], [60.6, 35], [63.0, 106], [64.8, 125], [66.5, 200],
    [68.0, 300], [70.6, 600], [72.0, 900], [73.3, 925], [80.6, 960]],
  camera: [
    [48.8, cam(40, 15, 6.4, U.car)],
    [52.5, cam(28, 20, 4.0, U.child)],
    [55.6, cam(28, 20, 4.0, U.child)],
    [57.8, cam(10, 26, 3.2, U.telematics)],
    [59.2, cam(10, 26, 3.2, U.telematics)],
    [61.0, cam(42, 12, 3.4, U.climate)],
    [62.4, cam(42, 12, 3.4, U.climate)],
    [64.6, cam(68, 10, 8.2, U.car)],
    [66.2, cam(66, 10, 8.0, U.car)],
    [68.2, cam(30, 14, 2.9, U.infotainment)],
    [72.6, cam(36, 16, 3.1, U.infotainment)],
    [74.6, cam(150, 18, 3.6, U.qnx)],
    [80.6, cam(160, 18, 3.6, U.qnx)],
  ],
  select: [[48.8, null], [53.0, 'radar'], [57.0, 'telematics'], [60.2, 'climate'], [62.8, 'body'], [66.4, 'infotainment'],
    [74.0, 'qnx']],
  zoom: [[75.4, { x: 1754, y: 200, s: 1 }], [77.4, { x: 1754, y: 200, s: 1.7 }], [80.6, { x: 1754, y: 200, s: 1.75 }]],
})

// 1:20.6 to 1:32.9 — ten minutes later: eCall, and the cabin held at 24 °C to the end of the session.
shots.ecall = replay({
  scenario: 'ev-street', start: 80.6, end: 92.9,
  sim: [[80.6, 600], [83.4, 616], [86.0, 640], [91.0, 2390], [92.9, 2398]],
  camera: [
    [80.6, cam(-15, 20, 4.4, U.telematics)],
    [84.6, cam(-5, 22, 3.9, U.telematics)],
    [87.4, cam(55, 14, 6.0, U.car)],
    [92.9, cam(70, 12, 6.4, U.car)],
  ],
  select: [[80.6, 'telematics'], [86.4, 'climate']],
  zoom: [[88.4, { x: 700, y: 120, s: 1 }], [90.4, { x: 700, y: 120, s: 1.45 }], [92.9, { x: 700, y: 120, s: 1.5 }]],
})

// 1:32.9 to 1:49.5 — petrol car in a closed garage: the engine interlock, fan and windows, eCall.
shots.garage = replay({
  scenario: 'ice-garage', start: 92.9, end: 109.5,
  sim: [[92.9, 0], [96.7, 8], [100.8, 18.5], [103.5, 22], [106.0, 60], [107.8, 109], [109.5, 115]],
  camera: [
    [92.9, cam(62, 12, 8.4, U.car)],
    [96.4, cam(50, 14, 6.4, U.car)],
    [99.6, cam(35, 24, 4.6, [0, 0.35, 0])],
    [103.8, cam(18, 26, 4.4, [0, 0.35, 0])],
    [105.6, cam(-80, 8, 5.4, U.car)],
    [107.4, cam(-70, 10, 5.4, U.car)],
    [109.5, cam(-20, 24, 3.6, U.telematics)],
  ],
  select: [[92.9, null], [99.0, 'power'], [105.4, 'body'], [107.6, 'telematics']],
})

// 1:49.5 to 1:58.3 — EV with 14 % battery: economy climate and the reserve for the emergency call.
shots.battery = replay({
  scenario: 'ev-low-battery', start: 109.5, end: 118.3,
  sim: [[109.5, 8], [112.0, 18], [118.3, 900]],
  camera: [
    [109.5, cam(70, 14, 5.0, U.power)],
    [113.0, cam(45, 16, 3.6, U.power)],
    [118.3, cam(30, 18, 3.4, U.power)],
  ],
  select: [[109.5, 'power']],
  zoom: [[113.2, { x: 1000, y: 120, s: 1 }], [115.2, { x: 1000, y: 120, s: 1.45 }], [118.3, { x: 1000, y: 120, s: 1.5 }]],
})

// 1:58.3 to 2:10.0 — the radar ECU dies; the gateway flags it and QNX fails safe.
shots.radar = replay({
  scenario: 'radar-fault', start: 118.3, end: 130.0,
  sim: [[118.3, 150], [122.3, 180], [125.4, 190], [130.0, 240]],
  camera: [
    [118.3, cam(30, 30, 3.4, U.radar)],
    [122.6, cam(20, 32, 2.6, U.radar)],
    [124.2, cam(55, 16, 3.0, U.gateway)],
    [126.4, cam(55, 16, 3.0, U.gateway)],
    [130.0, cam(32, 20, 4.2, U.child)],
  ],
  select: [[118.3, 'radar'], [124.6, 'gateway'], [127.0, 'qnx']],
})

// 2:10.0 to 2:20.6 — "Try to break it": the real C core in WebAssembly, driven from the panel.
shots.sandbox = (() => {
  const start = 130.0, end = 140.6
  const camAt = track([[start, cam(40, 15, 6.6, U.car)], [131.4, cam(36, 15, 8.6, U.car)], [end, cam(16, 18, 8.0, U.car)]])
  const zoomAt = track([[130.5, { x: 0, y: 0, s: 1 }], [131.5, { x: 0, y: 0, s: 1.25 }], [end, { x: 0, y: 0, s: 1.25 }]])
  let lastZoom = ''
  // Interactions: [time, action]; the cursor glides to each control before acting on it.
  const acts = [
    [130.3, { el: '#tabs button.try', click: true }],
    [132.0, { el: '#sb-temp', slide: [38, 12], dur: 1.6 }],
    [134.1, { el: '#sb-temp', slide: [12, 45], dur: 1.4 }],
    [135.9, { el: '#sandbox .seg[data-k="vehicle"] button[data-v="1"]', click: true }],
    [137.2, { el: '#sandbox .seg[data-k="place"] button[data-v="2"]', click: true }],
    [138.6, { el: '#sandbox .seg[data-k="occupant"] button[data-v="4"]', click: true }],
    [139.9, { el: '#sandbox .seg[data-k="occupant"] button[data-v="1"]', click: true }],
  ]
  let rects = {}
  let done = new Set()
  return {
    url: `${BASE}/?scenario=ev-street&t=0&paused&capture`,
    seconds: end - start,
    async setup(page) {
      done = new Set()
      rects = {}
      lastZoom = ''
    },
    async frame(page, f, fps, warm) {
      const t = start + f / fps
      const c = cameraOf(camAt(t))
      // Cursor path: from the previous action's control to the next one, arriving 0.35 s before it acts.
      let cx = 960, cy = 620, down = false
      // Layout rects without the 2D zoom: the cursor lives inside the zoomed page, so it uses unzoomed coordinates.
      const rectOf = async (sel) => (rects[sel] ??= await page.evaluate((s) => {
        const st = document.documentElement.style, keep = st.transform
        st.transform = ''
        const r = document.querySelector(s)?.getBoundingClientRect()
        st.transform = keep
        return r && r.width ? { x: r.x, y: r.y, w: r.width, h: r.height } : null
      }, sel))
      const point = async (a, k = 0.5) => {
        const r = await rectOf(a.el)
        if (!r) return [cx, cy]
        return [r.x + r.w * k, r.y + r.h / 2]
      }
      let prev = [1100, 640]
      for (let i = 0; i < acts.length; i++) {
        const [at, a] = acts[i]
        const sliderK = (v) => (v + 20) / 70
        const p0 = a.slide ? await point(a, sliderK(a.slide[0])) : await point(a)
        const arrive = at - 0.35
        const leave = i ? acts[i - 1][0] + (acts[i - 1][1].dur ?? 0.15) : at - 0.9
        if (t >= leave && t < arrive) {
          const k = ease((t - leave) / (arrive - leave))
          ;[cx, cy] = [lerp(prev[0], p0[0], k), lerp(prev[1], p0[1], k)]
        } else if (t >= arrive && t < at + (a.dur ?? 0.15)) {
          ;[cx, cy] = p0
          if (a.slide && t >= at) {
            const k = ease(Math.min(1, (t - at) / a.dur))
            const v = Math.round(lerp(a.slide[0], a.slide[1], k))
            ;[cx, cy] = await point(a, sliderK(v))
            down = true
            if (!warm)
              await page.evaluate(([s, v]) => {
                const el = document.querySelector(s)
                if (Number(el.value) !== v) {
                  el.value = String(v)
                  el.dispatchEvent(new Event('input'))
                }
              }, [a.el, v])
          } else if (a.click && t >= at) {
            down = t < at + 0.12
            if (!warm && !done.has(i)) {
              done.add(i)
              await page.evaluate((s) => document.querySelector(s).click(), a.el)
              rects = {}
            }
          }
        }
        if (t >= at + (a.dur ?? 0.15)) {
          prev = a.slide ? await point(a, sliderK(a.slide[1])) : await point(a)
          ;[cx, cy] = prev
        }
      }
      const z = zoomAt(t)
      const zs = `${z.x.toFixed(1)},${z.y.toFixed(1)},${z.s.toFixed(4)}`
      if (zs !== lastZoom) {
        lastZoom = zs
        await page.evaluate((z) => {
          const r = document.documentElement.style
          r.transformOrigin = `${z.x}px ${z.y}px`
          r.transform = z.s === 1 ? '' : `scale(${z.s})`
        }, z)
      }
      await page.evaluate(([c, x, y, down, show]) => {
        const k = window.__capture
        k.setPlaying(true)
        k.setSpeed(30)
        k.setCamera(c.pos, c.target, c.fov)
        k.cursor(x, y, show, down)
      }, [c, cx, cy, down, t >= 129.4])
    },
  }
})()

export default shots
