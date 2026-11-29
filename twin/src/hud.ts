/** Browser HUD: escalation ladder, live metrics, QNX timing, inspector and the timeline. */
import { tempColor } from './twin/materials.ts'
import { BIT, HVAC, PLACES, REASONS, STAGES, VEHICLES, decisionChanges, formatClock, interlockTexts, type Session, type Tick } from './session.ts'
import type { SandboxOptions } from './sandbox.ts'
import { describe, type InfoState, type UnitId } from './twin/rig.ts'

export type HudActions = {
  togglePlay: () => void
  setSpeed: (x: number) => void
  seek: (ms: number) => void
  chooseScenario: (id: string) => void
  enterXR: (mode: 'vr' | 'ar') => void
  select: (id: UnitId | null) => void
  /** Runs the decision core in the browser for a situation the visitor built (absent when the core failed to load). */
  runSandbox?: (o: SandboxOptions) => void
}

const UNIT_NAMES: Record<UnitId, string> = {
  qnx: 'Central computer · QNX OS 8.0',
  gateway: 'Zonal gateway',
  radar: 'Cabin radar ECU',
  climate: 'Climate ECU',
  body: 'Body ECU',
  power: 'Battery / engine',
  telematics: 'Telematics · eCall',
  infotainment: 'Infotainment',
}

const SHORT: Record<string, string> = {
  'ev-street': 'EV · street',
  'ice-garage': 'Petrol · closed garage',
  'ev-low-battery': 'EV · low battery',
  'carer-returns': 'Carer returns',
  'bag-on-seat': 'Bag on the seat',
  'radar-fault': 'Radar ECU fails',
}

const CSS = `
:root { --bg: rgba(6,12,22,0.72); --line: rgba(120,200,255,0.18); --txt: #e8f4ff; --dim: #8fb0c8; --ok: #39ff9c; --warn: #ffb020; --bad: #ff3b30; }
* { box-sizing: border-box; }
body { margin: 0; background: #03060b; color: var(--txt); font: 14px/1.35 Inter, system-ui, -apple-system, Segoe UI, sans-serif; overflow: hidden; }
#scene { position: fixed; inset: 0; }
.hud { position: fixed; pointer-events: none; z-index: 5; }
.panel { pointer-events: auto; background: var(--bg); border: 1px solid var(--line); border-radius: 14px; backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }
.mono { font-family: "JetBrains Mono", ui-monospace, Menlo, monospace; }
#top { top: 14px; left: 16px; right: 16px; display: flex; gap: 12px; align-items: center; }
#brand { padding: 10px 14px; display: flex; flex-direction: column; white-space: nowrap; }
#brand b { letter-spacing: 0.18em; font-size: 15px; }
#brand span { color: var(--dim); font-size: 12px; }
#tabs { display: flex; gap: 6px; padding: 6px; flex-wrap: wrap; }
#tabs button, .btn { pointer-events: auto; background: rgba(255,255,255,0.04); color: var(--txt); border: 1px solid var(--line); border-radius: 9px; padding: 7px 11px; font: inherit; cursor: pointer; }
#tabs button.on, .btn.on { background: rgba(57,255,156,0.14); border-color: rgba(57,255,156,0.6); }
#xr { margin-left: auto; display: flex; gap: 6px; padding: 6px; }
#ladder { top: 92px; left: 16px; width: 290px; padding: 12px; }
#ladder h4, #qnx h4, #insp h4 { margin: 0 0 8px; font-size: 11px; letter-spacing: 0.16em; color: var(--dim); font-weight: 600; }
.step { display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 9px; color: var(--dim); }
.step i { width: 10px; height: 10px; border-radius: 50%; border: 2px solid currentColor; flex: none; }
.step.done { color: #b8f5d6; } .step.done i { background: currentColor; }
.step.now { background: rgba(255,255,255,0.06); color: #fff; } .step.now i { background: var(--warn); border-color: var(--warn); box-shadow: 0 0 12px var(--warn); }
.step.now.s4 i { background: var(--bad); border-color: var(--bad); box-shadow: 0 0 14px var(--bad); }
#reason { margin-top: 10px; padding: 10px; border-radius: 10px; background: rgba(255,255,255,0.04); font-weight: 600; }
#locks div { margin-top: 6px; padding: 6px 9px; border-radius: 8px; background: rgba(255,59,48,0.14); border: 1px solid rgba(255,59,48,0.5); font-size: 12px; }
#metrics { top: 92px; left: 50%; transform: translateX(-50%); display: flex; gap: 10px; }
.m { padding: 9px 14px; min-width: 112px; text-align: center; }
.m small { display: block; color: var(--dim); font-size: 11px; letter-spacing: 0.08em; }
.m b { font-size: 22px; font-weight: 700; }
#qnx { top: 92px; right: 16px; width: 300px; padding: 12px; }
#qnx .row { display: flex; justify-content: space-between; margin: 3px 0; }
#spark { width: 100%; height: 54px; display: block; margin: 6px 0; }
#info { margin-top: 6px; padding: 6px 9px; border-radius: 8px; font-size: 12px; }
#insp { top: 330px; right: 16px; width: 300px; padding: 12px; }
#insp ul { list-style: none; margin: 0; padding: 0; }
#insp li { padding: 5px 8px; border-radius: 8px; cursor: pointer; color: var(--dim); }
#insp li:hover, #insp li.on { background: rgba(255,255,255,0.06); color: #fff; }
#detail { margin-top: 8px; white-space: pre-wrap; word-break: break-word; font-size: 12px; color: #cfe6f7; }
#bottom { left: 16px; right: 16px; bottom: 14px; padding: 10px 12px; display: flex; gap: 10px; align-items: center; }
#clock { min-width: 108px; font-size: 13px; color: var(--dim); }
#bar { flex: 1; height: 44px; cursor: pointer; display: block; }
#note { position: fixed; bottom: 76px; left: 50%; transform: translateX(-50%); color: var(--dim); font-size: 12px; z-index: 5; text-align: center; }
#sandbox { top: 388px; left: 16px; width: 290px; padding: 12px; display: none; }
#sandbox.open { display: block; }
#sandbox h4 { margin: 0 0 4px; font-size: 11px; letter-spacing: 0.16em; color: var(--warn); font-weight: 600; }
#sandbox p { margin: 0 0 10px; color: var(--dim); font-size: 12px; }
#sandbox label { display: block; margin: 9px 0 3px; font-size: 12px; color: var(--dim); }
#sandbox label b { float: right; color: var(--txt); }
#sandbox input[type=range] { width: 100%; accent-color: #ffb020; }
#sandbox .seg { display: flex; gap: 4px; flex-wrap: wrap; }
#sandbox .seg button { flex: 1; padding: 6px 6px; font-size: 12px; }
#tabs button.try { border-color: rgba(255,176,32,0.7); color: #ffd27a; }
#tabs button.try.on { background: rgba(255,176,32,0.18); }
@media (max-width: 900px) { #metrics { top: auto; bottom: 76px; } #note { display: none; } #ladder { width: 220px; } #qnx, #insp { width: 230px; } }
`

/** The browser HUD. Call `render` every frame; it only touches the DOM when values change. */
export class Hud {
  private readonly el = (id: string) => document.getElementById(id) as HTMLElement
  private readonly spark: HTMLCanvasElement
  private readonly bar: HTMLCanvasElement
  private session: Session | null = null
  private changes: Tick[] = []
  private lastSig = ''

  constructor(actions: HudActions, scenarios: Array<{ id: string; title: string }>) {
    const style = document.createElement('style')
    style.textContent = CSS
    document.head.append(style)
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div id="top" class="hud">
        <div id="brand" class="panel"><b>LIFELINE</b><span>Real-time rescue arbiter · QNX OS 8.0</span></div>
        <div id="tabs" class="panel"></div>
        <div id="xr" class="panel"><button class="btn" id="vr">Enter VR</button><button class="btn" id="ar">Enter AR</button></div>
      </div>
      <div id="ladder" class="hud panel"><h4>ESCALATION</h4><div id="steps"></div><div id="reason"></div><div id="locks"></div></div>
      <div id="sandbox" class="hud panel"><h4>TRY TO BREAK IT</h4>
        <p>Build any situation. The same C decision core that runs on QNX, compiled to WebAssembly, decides in your browser.</p>
        <label>Outside temperature <b id="sb-temp-v"></b></label><input id="sb-temp" type="range" min="-20" max="50" step="1" value="38">
        <label id="sb-soc-l">Battery <b id="sb-soc-v"></b></label><input id="sb-soc" type="range" min="0" max="100" step="1" value="40">
        <label>Car</label><div class="seg" data-k="vehicle"><button class="btn on" data-v="0">Electric</button><button class="btn" data-v="1">Petrol</button></div>
        <label>Parked in</label><div class="seg" data-k="place"><button class="btn on" data-v="0">Street</button><button class="btn" data-v="1">Open garage</button><button class="btn" data-v="2">Closed garage</button></div>
        <label>Left inside</label><div class="seg" data-k="occupant"><button class="btn on" data-v="1">Child</button><button class="btn" data-v="3">Pet</button><button class="btn" data-v="2">Adult</button><button class="btn" data-v="4">Bag</button><button class="btn" data-v="0">Nobody</button></div>
      </div>
      <div id="metrics" class="hud"></div>
      <div id="qnx" class="hud panel"><h4>QNX TIMING · RECORDED ON QNX</h4>
        <div class="row"><span>Period</span><b class="mono" id="q-period"></b></div>
        <div class="row"><span>Period jitter</span><b class="mono" id="q-late"></b></div>
        <canvas id="spark" width="560" height="108"></canvas>
        <div class="row"><span>Worst this session</span><b class="mono" id="q-worst"></b></div>
        <div class="row"><span>Deadline misses</span><b class="mono" id="q-miss"></b></div>
        <div id="info"></div></div>
      <div id="insp" class="hud panel"><h4>COMPONENTS · CLICK TO INSPECT</h4><ul id="units"></ul><div id="detail" class="mono"></div></div>
      <div id="note"></div>
      <div id="bottom" class="hud panel">
        <button class="btn" id="play">❚❚</button>
        <button class="btn" data-speed="10">10×</button><button class="btn on" data-speed="30">30×</button><button class="btn" data-speed="60">60×</button>
        <span id="clock" class="mono"></span>
        <canvas id="bar" width="1600" height="88"></canvas>
      </div>`,
    )
    this.spark = this.el('spark') as HTMLCanvasElement
    this.bar = this.el('bar') as HTMLCanvasElement

    const tabs = this.el('tabs')
    for (const s of scenarios) {
      const b = document.createElement('button')
      b.textContent = SHORT[s.id] ?? s.title.split(',')[0] ?? s.id
      b.title = s.title
      b.dataset.id = s.id
      b.onclick = () => actions.chooseScenario(s.id)
      tabs.append(b)
    }
    if (actions.runSandbox) this.buildSandbox(tabs, actions.runSandbox)
    this.el('steps').innerHTML = STAGES.map((n, i) => `<div class="step s${i}" data-i="${i}"><i></i>${n}</div>`).join('')
    const units = this.el('units')
    for (const [id, name] of Object.entries(UNIT_NAMES)) {
      const li = document.createElement('li')
      li.textContent = name
      li.dataset.id = id
      li.onclick = () => actions.select(id as UnitId)
      units.append(li)
    }
    this.el('play').onclick = () => actions.togglePlay()
    document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => {
      b.onclick = () => {
        document.querySelectorAll('[data-speed]').forEach((x) => x.classList.remove('on'))
        b.classList.add('on')
        actions.setSpeed(Number(b.dataset.speed))
      }
    })
    this.el('vr').onclick = () => actions.enterXR('vr')
    this.el('ar').onclick = () => actions.enterXR('ar')
    const seekAt = (e: PointerEvent) => {
      if (!this.session) return
      const r = this.bar.getBoundingClientRect()
      actions.seek(((e.clientX - r.left) / r.width) * this.session.durationMs)
    }
    this.bar.addEventListener('pointerdown', (e) => {
      seekAt(e)
      const move = (ev: PointerEvent) => seekAt(ev)
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), { once: true })
    })
  }

  private buildSandbox(tabs: HTMLElement, run: (o: SandboxOptions) => void): void {
    const opts: SandboxOptions = { outsideC: 38, socPct: 40, vehicle: 0, place: 0, occupant: 1, minutes: 30 }
    const temp = this.el('sb-temp') as HTMLInputElement
    const soc = this.el('sb-soc') as HTMLInputElement
    const go = (): void => {
      opts.outsideC = Number(temp.value)
      opts.socPct = Number(soc.value)
      this.el('sb-temp-v').textContent = `${opts.outsideC} °C`
      this.el('sb-soc-v').textContent = `${opts.socPct} %`
      this.el('sb-soc-l').firstChild!.textContent = opts.vehicle === 1 ? 'Fuel ' : 'Battery '
      run(opts)
    }
    temp.oninput = go
    soc.oninput = go
    document.querySelectorAll<HTMLElement>('#sandbox .seg').forEach((seg) => {
      seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
        b.onclick = () => {
          seg.querySelectorAll('button').forEach((x) => x.classList.remove('on'))
          b.classList.add('on')
          ;(opts as Record<string, number>)[seg.dataset.k as string] = Number(b.dataset.v)
          go()
        }
      })
    })
    const b = document.createElement('button')
    b.textContent = 'Try to break it'
    b.className = 'try'
    b.dataset.id = 'sandbox'
    b.title = 'Build your own situation and watch the real decision core react'
    b.onclick = go
    tabs.append(b)
  }

  /** Shows which XR modes the device supports. */
  setXRSupport(vr: boolean, ar: boolean): void {
    ;(this.el('vr') as HTMLButtonElement).style.display = vr ? '' : 'none'
    ;(this.el('ar') as HTMLButtonElement).style.display = ar ? '' : 'none'
    if (!vr && !ar) this.el('xr').style.display = 'none'
  }

  /** Switches to a new session. */
  setSession(s: Session): void {
    this.session = s
    this.changes = decisionChanges(s)
    this.lastSig = ''
    document.querySelectorAll<HTMLButtonElement>('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.id === s.header.scenario))
    const sandbox = s.header.source === 'wasm'
    this.el('sandbox').classList.toggle('open', sandbox)
    this.el('qnx').style.display = sandbox ? 'none' : ''
    const rig = s.header.source === 'qnx+can' ? 'QNX OS 8.0 + 5 STM32 ECUs on CAN FD' : 'QNX OS 8.0'
    this.el('note').textContent = sandbox
      ? `${s.header.title} · ${PLACES[s.header.place]} — decided in your browser by the same C core as on QNX (${s.ticks.length} decisions; real-time timing is only measured on QNX)`
      : `${s.header.title} · ${VEHICLES[s.header.vehicle]} · ${PLACES[s.header.place]} — replay of a real run on ${rig} (${s.ticks.length} decisions)`
  }

  /** Updates the HUD for the current time. */
  render(t: Tick, ms: number, playing: boolean, selected: UnitId | null, info: InfoState): void {
    const s = this.session
    if (!s) return
    this.drawBar(ms)
    this.el('clock').textContent = `${formatClock(ms)} / ${formatClock(s.durationMs)}`
    this.el('play').textContent = playing ? '❚❚' : '▶'

    const sig = `${t.tick}|${selected}|${info}`
    if (sig === this.lastSig) return
    this.lastSig = sig

    document.querySelectorAll<HTMLElement>('.step').forEach((el) => {
      const i = Number(el.dataset.i)
      el.classList.toggle('done', i < t.stage)
      el.classList.toggle('now', i === t.stage)
    })
    this.el('reason').textContent = REASONS[t.reason] ?? '—'
    this.el('locks').innerHTML = interlockTexts(t.interlocks).map((x) => `<div>⛔ ${x}</div>`).join('')

    const ice = s.header.vehicle === 1
    const mth = t.mth >= 999 ? '—' : `${t.mth.toFixed(0)} min`
    const climate = t.hvac >= 2 ? `${HVAC[t.hvac]} ${t.setpoint.toFixed(0)}°` : HVAC[t.hvac] ?? '—'
    const metrics: Array<[string, string, string]> = [
      ['CABIN', `${t.cabin_c.toFixed(1)} °C`, tempColor(t.cabin_c)],
      ['OUTSIDE', `${s.header.outside_c.toFixed(0)} °C`, '#e8f4ff'],
      ['HARM IN', mth, t.mth < 15 ? '#ff3b30' : '#e8f4ff'],
      ['CLIMATE', climate, t.hvac ? '#5ab8ff' : '#8fb0c8'],
      [ice ? 'FUEL' : 'BATTERY', `${t.soc.toFixed(1)} %`, t.soc < 15 ? '#ffb020' : '#e8f4ff'],
    ]
    if (t.ecu && t.hvac >= 2) metrics.push(['COMPRESSOR', `${t.ecu.duty} %`, '#5ab8ff'])
    if (ice) metrics.push(['CO', `${t.co_ppm.toFixed(0)} ppm`, t.co_ppm > 35 ? '#ff3b30' : '#e8f4ff'])
    if ((t.bits & BIT.ecall) !== 0) metrics.push(['eCALL', '112 ACTIVE', '#ff2d55'])
    this.el('metrics').innerHTML = metrics.map(([k, v, c]) => `<div class="m panel"><small>${k}</small><b style="color:${c}">${v}</b></div>`).join('')

    this.el('q-period').textContent = `${(t.period_us / 1000).toFixed(0)} ms`
    this.el('q-late').textContent = `${(t.late_us / 1000).toFixed(2)} ms`
    this.el('q-worst').textContent = `${(s.worstLateUs / 1000).toFixed(2)} ms`
    this.el('q-miss').textContent = String(s.missesInSession)
    const infoEl = this.el('info')
    infoEl.textContent =
      info === 'crashed' ? 'Infotainment CRASHED → restarted by the supervisor. Arbiter unaffected.'
        : info === 'hog' ? 'Infotainment saturating the CPU (fault injected). Arbiter unaffected.'
          : 'Infotainment running normally.'
    infoEl.style.background = info === 'normal' ? 'rgba(57,255,156,0.10)' : 'rgba(255,59,48,0.16)'
    this.drawSpark(t)

    document.querySelectorAll<HTMLElement>('#units li').forEach((li) => li.classList.toggle('on', li.dataset.id === selected))
    this.el('detail').textContent = selected ? describe(selected, t, s, info).join('\n') : 'Click a component in the car or in this list.'
  }

  private drawSpark(t: Tick): void {
    const s = this.session as Session
    const g = this.spark.getContext('2d') as CanvasRenderingContext2D
    const w = this.spark.width
    const h = this.spark.height
    g.clearRect(0, 0, w, h)
    const idx = s.ticks.indexOf(t)
    const from = Math.max(0, idx - 120)
    const win = s.ticks.slice(from, idx + 1)
    const max = Math.max(2000, ...win.map((x) => x.late_us))
    // Deadline line (the period) would be off scale: show the budget used instead.
    g.fillStyle = 'rgba(57,255,156,0.08)'
    g.fillRect(0, 0, w, h)
    g.strokeStyle = '#39ff9c'
    g.lineWidth = 3
    g.beginPath()
    win.forEach((x, i) => {
      const px = (i / 120) * w
      const py = h - (x.late_us / max) * (h - 8) - 4
      if (i === 0) g.moveTo(px, py)
      else g.lineTo(px, py)
    })
    g.stroke()
    g.fillStyle = '#8fb0c8'
    g.font = '20px ui-monospace, monospace'
    g.fillText(`jitter · scale ${(max / 1000).toFixed(1)} ms of a ${(t.period_us / 1000).toFixed(0)} ms period`, 8, 22)
  }

  private drawBar(ms: number): void {
    const s = this.session as Session
    const g = this.bar.getContext('2d') as CanvasRenderingContext2D
    const w = this.bar.width
    const h = this.bar.height
    g.clearRect(0, 0, w, h)
    const x = (t: number) => (t / s.durationMs) * w
    const stageColor = ['#2a3b4d', '#4cc9ff', '#ffb020', '#ff7a1a', '#ff2d55']
    for (let i = 0; i < this.changes.length; i++) {
      const c = this.changes[i] as Tick
      const next = (this.changes[i + 1]?.t_ms ?? s.durationMs) as number
      g.fillStyle = stageColor[c.stage] ?? '#2a3b4d'
      g.globalAlpha = 0.55
      g.fillRect(x(c.t_ms), 30, Math.max(2, x(next) - x(c.t_ms)), 26)
    }
    g.globalAlpha = 1
    g.fillStyle = '#e8f4ff'
    g.font = '19px Inter, system-ui, sans-serif'
    s.events.forEach((e, i) => {
      const ex = x(e.t_ms)
      g.fillStyle = e.event.includes('crash') || e.event.includes('fault') ? '#ff3b30' : e.event.includes('hog') ? '#ffb020' : '#39ff9c'
      g.fillRect(ex - 2, 4, 4, 80)
      g.fillText(e.event.replace('infotainment_', 'infotainment ').replace('radar_ecu_fault', 'radar ECU dies'), ex + 6, i % 2 ? 84 : 22)
    })
    g.fillStyle = '#ffffff'
    g.fillRect(x(ms) - 2, 0, 4, h)
  }
}
