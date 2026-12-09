import React from 'react'
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion'
import qnxConsole from './data/qnx-console.json'
import canHil from './data/can-hil.json'
import { Grid, Terminal, type Highlight, type TermLine } from './Terminal'
import { C, MONO, SANS, clamp01, easeInOut, easeOut } from './theme'

const useT = () => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  return frame / fps
}
/** Fades a block in at `a` and out at `b` (seconds), with a small rise. */
const fade = (t: number, a: number, b: number, d = 0.45) => easeOut((t - a) / d) * (1 - easeOut((t - b) / d))

const Header: React.FC<{ kicker: string; title: string; sub: string }> = ({ kicker, title, sub }) => (
  <div>
    <div style={{ fontSize: 18, letterSpacing: 4, color: C.green, fontWeight: 600 }}>{kicker}</div>
    <div style={{ fontSize: 46, fontWeight: 800, letterSpacing: -1, marginTop: 6 }}>{title}</div>
    <div style={{ fontSize: 20, color: C.dim, marginTop: 4 }}>{sub}</div>
  </div>
)

// ---------------------------------------------------------------- 0:14.6 — the real QNX boot
type Row = { t: number; line: string }
export const QNX_BOOT_SECONDS = 37.24 - 14.64
export const QnxBoot: React.FC = () => {
  const exec = 1.25
  const cmd = 'QNX_PIN=0 QNX_CPUS=1 tools/qnx-run.sh && tail -f qnx/vm/output/console.log'
  const rows = qnxConsole as Row[]
  const lines: TermLine[] = [
    { t: 0.2, text: cmd, cmd: true, typeDur: exec - 0.25 },
    { t: exec + 0.04, text: 'QNX booting (accel: -cpu max); console: /home/claude/lifeline-kairo/qnx/vm/output/console.log' },
    ...rows.filter((r) => r.line.trim() !== '').map((r) => ({ t: exec + 0.08 + r.t, text: r.line })),
  ]
  const at = (s: string) => exec + 0.08 + (rows.find((r) => r.line.includes(s))?.t ?? 0)
  const hl: Highlight[] = [
    { match: 'lifelined: started', from: at('lifelined: started classifierd'), to: 8.9, color: C.cyan, note: 'Supervisor · lifelined', sub: 'posix_spawn() three processes\nrestarts whatever dies' },
    { match: 'arbiterd: running', from: 9.0, to: 14.4, color: C.green, note: 'Arbiter · SCHED_FIFO 60', sub: 'woken by a kernel timer pulse\nevery 50 ms' },
    { match: 'classifierd: serving', from: 14.5, to: 17.7, color: C.violet, note: 'Radar classifier', sub: 'name_attach() · MsgSend / MsgReply\nnative QNX message passing' },
    { match: 'infotainmentd: up', from: 17.8, to: 22.7, color: C.warn, note: 'Infotainment stand-in', sub: 'priority 20 · busy threads,\nthen a real crash on command' },
  ]
  return (
    <Terminal
      title="lifeline-kairo — bash"
      lines={lines}
      highlights={hl}
      badge={(t) => (t < exec ? 'QEMU x86_64 · TCG' : `boot  t = ${Math.min(t - exec, rows[rows.length - 1]!.t + 0.08).toFixed(2)} s`)}
      header={<Header kicker="RUNS ON QNX OS 8.0" title="The real boot, in QEMU" sub="Image built with mkqnximage · console lines at the times they were captured" />}
    />
  )
}

// ---------------------------------------------------------------- 0:37.2 — the vehicle network and the rig
type Cap = { cmd: string; rows: Row[] }
export const CAN_SECONDS = 48.8 - 37.24
export const CanBus: React.FC = () => {
  const cap = canHil as Cap
  const rows = cap.rows.filter((r) => !r.line.startsWith('jq: '))
  const up = rows.find((r) => r.line === 'vehicle network up')!.t
  // Renode takes `up` seconds to boot five MCUs: that wait is shown fast-forwarded, the rest in real time.
  const exec = 1.1, ffEnd = 3.2, speed = up / (ffEnd - exec)
  const cmd2At = ffEnd + 0.15, cmd3At = cmd2At + 0.85, live = cmd3At + 1.25
  const map = (r: number) => (r <= up ? exec + r / speed : live + (r - up))
  const lines: TermLine[] = [
    { t: 0.15, text: 'CAN_PIN=1 tools/can-run.sh /tmp/rl/renode', cmd: true, typeDur: exec - 0.2 },
    { t: map(up), text: 'vehicle network up' },
    { t: cmd2At, text: 'core/build/hil_host ev-street /tmp/run.jsonl --speed 20 --hog 300 --calm 700 --crash 900 &', cmd: true, typeDur: 0.65 },
    { t: cmd3At, text: rows.find((r) => r.line.startsWith('$ tail'))!.line.slice(2).replace('run.jsonl', '/tmp/run.jsonl'), cmd: true, typeDur: 1.1 },
    ...rows.filter((r) => r.line.startsWith('{')).map((r) => ({ t: map(r.t), text: r.line })),
  ]
  const hl: Highlight[] = [
    { match: 'hil_host', from: 3.6, to: 6.0, color: C.cyan, note: 'Test rig plays the physics', sub: 'cabin heat · energy · CO · breathing\ncore/hil_host.c + core/sim.c' },
    { match: '"ecu"', from: 6.1, to: 11.6, color: C.warn, note: 'Only what the ECUs did', sub: 'compressor duty, fan, horn read\nback from the CAN bus' },
  ]
  const ecus = ['Cabin radar ECU', 'Climate ECU', 'Body ECU', 'Power ECU', 'Zonal gateway']
  return (
    <Terminal
      title="lifeline-kairo — vehicle network"
      lines={lines}
      highlights={hl}
      badge={(t) =>
        t > exec && t < ffEnd ? (
          <span style={{ color: C.warn }}>⏩ ×{speed.toFixed(1)} · Renode boots 5 MCUs</span>
        ) : t >= ffEnd ? (
          'real time ×1'
        ) : (
          'host terminal'
        )
      }
      header={<Header kicker="HARDWARE IN THE LOOP" title="Five microcontrollers on CAN FD" sub="STM32L552 (Cortex-M33) firmware in Renode · the rig moves the plant from what they report" />}
      side={(t) => (
        <div style={{ marginBottom: 22, padding: '18px 22px', borderRadius: 14, background: C.panel, border: `1px solid ${C.line}`, opacity: fade(t, 0.4, 99) }}>
          <div style={{ fontSize: 15, letterSpacing: 3, color: C.dim, fontWeight: 600, marginBottom: 10 }}>CAN FD BUS</div>
          {ecus.map((e, i) => {
            const on = t >= map(up) - 0.05 + i * 0.08
            return (
              <div key={e} style={{ display: 'flex', alignItems: 'center', gap: 12, height: 36, fontSize: 21, color: on ? C.txt : C.dim }}>
                <div style={{ width: 12, height: 12, borderRadius: 6, background: on ? C.green : '#33465c', boxShadow: on ? `0 0 12px ${C.green}` : 'none' }} />
                {e}
                <span style={{ marginLeft: 'auto', fontFamily: MONO, fontSize: 15, color: C.dim }}>STM32</span>
              </div>
            )
          })}
        </div>
      )}
    />
  )
}

// ---------------------------------------------------------------- 0:00 — opening over the twin
export const OPEN_SECONDS = 14.64
export const Opening: React.FC = () => {
  const t = useT()
  const fact = (a: number, b: number, big: string, src: string) => {
    const k = fade(t, a, b, 0.6)
    return (
      <div style={{ position: 'absolute', left: 110, bottom: 130, opacity: k, transform: `translateY(${(1 - k) * 16}px)` }}>
        <div style={{ fontSize: 44, fontWeight: 700, color: C.txt, maxWidth: 880, lineHeight: 1.18, letterSpacing: -0.6, textShadow: '0 2px 24px rgba(0,0,0,0.8)' }}>{big}</div>
        <div style={{ fontSize: 18, color: C.dim, marginTop: 12 }}>{src}</div>
      </div>
    )
  }
  const k = fade(t, 11.3, 99, 0.8)
  return (
    // Transparent overlay: rendered with alpha and laid over the twin's opening shot by the assembly script.
    <AbsoluteFill style={{ fontFamily: SANS }}>
      <AbsoluteFill style={{ background: 'linear-gradient(90deg, rgba(3,6,11,0.9) 0%, rgba(3,6,11,0.55) 40%, transparent 75%), linear-gradient(0deg, rgba(3,6,11,0.85) 0%, transparent 45%)' }} />
      <AbsoluteFill style={{ opacity: easeOut(1 - t / 1.2), background: C.bg }} />
      {fact(0.9, 5.4, 'In the US, 37 children a year die of heatstroke in a parked car.', 'NSC · data by Jan Null, San José State University')}
      {fact(5.9, 10.6, 'More than half were forgotten by the adult who drove them.', 'NHTSA · 1,010 deaths from 1998 to 2024')}
      <div style={{ position: 'absolute', left: 110, bottom: 120, opacity: k, transform: `translateY(${(1 - k) * 16}px)` }}>
        <div style={{ fontSize: 20, letterSpacing: 6, color: C.green, fontWeight: 600 }}>QNX OS 8.0 · REAL-TIME RESCUE ARBITER</div>
        <div style={{ fontSize: 120, fontWeight: 800, letterSpacing: -3, color: C.txt, lineHeight: 1.05 }}>Lifeline</div>
      </div>
    </AbsoluteFill>
  )
}

// ---------------------------------------------------------------- 2:20.6 — results and architecture
const SESSIONS = [
  ['ev-street', 2397, 2.15, 7.1],
  ['ice-garage', 2395, 2.24, 5.2],
  ['ev-low-battery', 2396, 5.95, 23.4],
  ['radar-fault', 895, 1.76, 5.6],
  ['bag-on-seat', 595, 2.1, 3.7],
  ['carer-returns', 474, 2.52, 1.3],
] as const
const fmt = (n: number) => Math.round(n).toLocaleString('en-US')

export const RESULTS_SECONDS = 157.2 - 140.6
export const Results: React.FC = () => {
  const t = useT()
  const partA = 1 - easeInOut((t - 5.0) / 0.7)
  const count = (to: number, a: number, d = 1.1) => to * easeOut((t - a) / d)
  const big = (a: number, value: string, label: string, color: string) => (
    <div style={{ flex: 1, opacity: easeOut((t - a) / 0.4), transform: `translateY(${(1 - easeOut((t - a) / 0.4)) * 20}px)` }}>
      <div style={{ fontSize: 112, fontWeight: 800, color, letterSpacing: -3, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      <div style={{ fontSize: 26, color: C.dim, marginTop: -6 }}>{label}</div>
    </div>
  )
  return (
    <AbsoluteFill style={{ background: `radial-gradient(1400px 800px at 50% 30%, #0b1a2b 0%, ${C.bg} 70%)`, fontFamily: SANS, color: C.txt }}>
      <Grid />
      {partA > 0 && (
        <AbsoluteFill style={{ padding: '80px 110px', opacity: partA, transform: `scale(${1 - (1 - partA) * 0.04})` }}>
          <div style={{ fontSize: 18, letterSpacing: 4, color: C.green, fontWeight: 600 }}>RECORDED ON QNX · INFOTAINMENT FLOODING EVERY CPU, THEN CRASHING</div>
          <div style={{ display: 'flex', marginTop: 30 }}>
            {big(0.4, fmt(count(6, 0.4, 0.6)), 'scenarios', C.txt)}
            {big(1.7, fmt(count(9152, 1.7, 1.4)), 'decisions every 50 ms', C.cyan)}
            {big(3.4, '0', 'missed deadlines', C.green)}
          </div>
          <div style={{ marginTop: 46, borderRadius: 16, background: C.panel, border: `1px solid ${C.line}`, padding: '10px 26px' }}>
            {[['Session', 'Decisions', 'Worst period jitter', 'Worst tick', 'Missed (50 ms)'], ...SESSIONS].map((r, i) => {
              const a = 0.9 + i * 0.22
              const k = easeOut((t - a) / 0.35)
              const head = i === 0
              const s = r as readonly [string, number, number, number]
              return (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1.2fr 1fr 1fr', height: 52, alignItems: 'center', opacity: k, borderTop: i > 1 ? `1px solid ${C.line}` : 'none', fontSize: head ? 17 : 24, color: head ? C.dim : C.txt, letterSpacing: head ? 1.5 : 0, textTransform: head ? 'uppercase' : 'none', fontFamily: head ? SANS : MONO }}>
                  {head ? (r as string[]).map((c, j) => <div key={j} style={{ textAlign: j ? 'right' : 'left' }}>{c}</div>) : (
                    <>
                      <div>{s[0]}</div>
                      <div style={{ textAlign: 'right' }}>{fmt(s[1] * easeOut((t - a) / 1.0))}</div>
                      <div style={{ textAlign: 'right' }}>{(s[2] * easeOut((t - a) / 1.0)).toFixed(2)} ms</div>
                      <div style={{ textAlign: 'right' }}>{(s[3] * easeOut((t - a) / 1.0)).toFixed(1)} ms</div>
                      <div style={{ textAlign: 'right', color: C.green, fontWeight: 700 }}>0</div>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </AbsoluteFill>
      )}
      {t > 4.9 && <Architecture t={t - 5.3} />}
    </AbsoluteFill>
  )
}

/** The architecture drawing itself: boxes appear, links draw along their length, mechanisms light up as named. */
const Architecture: React.FC<{ t: number }> = ({ t }) => {
  const box = (x: number, y: number, w: number, h: number, a: number, color: string, title: string, sub: string, glow = 0) => {
    const k = easeOut((t - a) / 0.5)
    return (
      <g opacity={k} transform={`translate(0 ${(1 - k) * 12})`}>
        <rect x={x} y={y} width={w} height={h} rx={14} fill="rgba(10,20,32,0.92)" stroke={color} strokeOpacity={0.45 + 0.55 * glow} strokeWidth={1.5 + 2 * glow} />
        {glow > 0 && <rect x={x - 6} y={y - 6} width={w + 12} height={h + 12} rx={18} fill="none" stroke={color} strokeOpacity={0.35 * glow} strokeWidth={8} />}
        <text x={x + 20} y={y + 38} fill={C.txt} fontSize={24} fontWeight={700} fontFamily={SANS}>{title}</text>
        {sub.split('\n').map((l, i) => <text key={i} x={x + 20} y={y + 66 + i * 24} fill={C.dim} fontSize={17} fontFamily={MONO}>{l}</text>)}
      </g>
    )
  }
  const group = (x: number, y: number, w: number, h: number, a: number, color: string, label: string) => {
    const k = easeOut((t - a) / 0.6)
    const per = 2 * (w + h)
    return (
      <g>
        <rect x={x} y={y} width={w} height={h} rx={22} fill="none" stroke={color} strokeOpacity={0.5} strokeWidth={2} strokeDasharray={per} strokeDashoffset={per * (1 - k)} />
        <text x={x + 24} y={y - 14} fill={color} fontSize={18} fontWeight={600} letterSpacing={3} fontFamily={SANS} opacity={k}>{label}</text>
      </g>
    )
  }
  const link = (d: string, len: number, a: number, color: string, label?: string, lx = 0, ly = 0, dur = 0.6) => {
    const k = easeOut((t - a) / dur)
    return (
      <g>
        <path d={d} fill="none" stroke={color} strokeWidth={3} strokeDasharray={len} strokeDashoffset={len * (1 - k)} strokeLinecap="round" />
        {label && <text x={lx} y={ly} fill={color} fontSize={17} fontFamily={MONO} opacity={easeOut((t - a - dur * 0.6) / 0.3)}>{label}</text>}
      </g>
    )
  }
  // Mechanism call-outs, timed to the narration.
  const mech = [
    { a: 0.5, at: 'arb', title: 'Timer pulses', sub: 'kernel wakes the arbiter every 50 ms' },
    { a: 1.7, at: 'cls', title: 'Priority inheritance', sub: 'the classifier runs at 60 while it serves' },
    { a: 3.6, at: 'sup', title: 'Supervisor', sub: 'a crashed process is restarted' },
    { a: 4.8, at: 'inf', title: 'Strict priorities', sub: '60 always runs before 20' },
  ]
  const lit = (id: string) => {
    const m = mech.find((x) => x.at === id)
    return m ? fade(t, m.a, 99, 0.4) * (t > 6.8 ? 0.6 : 1) : 0
  }
  const rescue = easeOut((t - 6.8) / 0.6)
  const qx = 1000, qy = 150
  return (
    <AbsoluteFill style={{ opacity: easeOut((t + 0.4) / 0.6) }}>
      <div style={{ position: 'absolute', left: 110, top: 64, fontSize: 18, letterSpacing: 4, color: C.green, fontWeight: 600 }}>HOW IT WORKS</div>
      <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0 }}>
        {group(90, 170, 380, 230, 0.0, C.dim, 'HIL RIG (HOST)')}
        {box(120, 210, 320, 150, 0.2, C.dim, 'Plant model', 'cabin heat · energy\nCO · radar breathing')}
        {group(90, 480, 380, 470, 0.25, C.warn, 'CAN FD · 5 × STM32')}
        {box(120, 520, 320, 70, 0.4, C.warn, 'Radar · Climate · Body', '')}
        {box(120, 610, 320, 110, 0.5, C.warn, 'Power ECU', 'own engine interlock')}
        {box(120, 740, 320, 180, 0.6, C.warn, 'Zonal gateway', 'one frame per 50 ms\nradar lost after 500 ms')}
        {group(qx - 40, qy + 20, 860, 780, 0.35, C.green, 'QNX OS 8.0 · QEMU x86_64')}
        {box(qx, qy + 60, 780, 120, 0.6, C.cyan, 'lifelined · supervisor', 'posix_spawn() · wait() · restart', lit('sup'))}
        {box(qx, qy + 230, 460, 200, 0.75, C.green, 'arbiterd · SCHED_FIFO 60', 'timer_create(SIGEV_PULSE)\nMsgReceivePulse() · 50 ms\nClockCycles() timing', lit('arb') + rescue * 0.8)}
        {box(qx + 500, qy + 230, 280, 200, 0.85, C.violet, 'classifierd', 'name_attach()\nMsgReceive()\nMsgReply()', lit('cls'))}
        {box(qx, qy + 480, 780, 120, 0.95, C.warn, 'infotainmentd · priority 20', 'busy thread per CPU · real crash', lit('inf'))}
        {link(`M 440 830 C 700 830, 760 ${qy + 330}, ${qx} ${qy + 330}`, 760, 1.0, C.warn, 'UDP frame / 50 ms', 600, 640)}
        {link(`M ${qx} ${qy + 380} C 760 ${qy + 400}, 700 880, 440 880`, 760, 1.15, C.green, 'decision', 600, 905)}
        {link(`M ${qx + 460} ${qy + 300} L ${qx + 500} ${qy + 300}`, 40, 1.7, C.violet)}
        {link(`M ${qx + 500} ${qy + 360} L ${qx + 460} ${qy + 360}`, 40, 1.9, C.violet)}
        {link(`M 280 590 L 280 610`, 20, 0.6, C.warn)}
        {link(`M 280 360 L 280 520`, 160, 0.7, C.dim, 'sensor frames', 296, 425)}
        {link(`M ${qx + 230} ${qy + 180} L ${qx + 230} ${qy + 230}`, 50, 3.6, C.cyan)}
        {link(`M ${qx + 640} ${qy + 180} L ${qx + 640} ${qy + 230}`, 50, 3.65, C.cyan)}
        {link(`M ${qx} ${qy + 120} H ${qx - 20} V ${qy + 540} H ${qx}`, 460, 3.7, C.cyan)}
      </svg>
      <div style={{ position: 'absolute', left: qx, top: qy + 625, width: 780, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        {mech.map((m, i) => {
          const k = fade(t, m.a, 99, 0.4)
          return (
            <div key={i} style={{ opacity: k, transform: `translateY(${(1 - k) * 10}px)`, padding: '10px 16px', borderRadius: 12, background: C.panel, border: `1px solid ${C.green}44` }}>
              <div style={{ fontSize: 22, fontWeight: 700, color: C.green }}>{m.title}</div>
              <div style={{ fontSize: 16, color: C.dim }}>{m.sub}</div>
            </div>
          )
        })}
      </div>
      <div style={{ position: 'absolute', left: 110, bottom: 28, fontSize: 30, fontWeight: 700, opacity: rescue, color: C.txt }}>
        The rescue never waits for the rest of the car.
      </div>
    </AbsoluteFill>
  )
}

// ---------------------------------------------------------------- 2:37.2 — end card
export const END_SECONDS = 161.3 - 157.2
export const EndCard: React.FC = () => {
  const t = useT()
  const k = easeOut((t - 0.2) / 0.9)
  const out = 1 - easeInOut((t - 3.3) / 0.8)
  return (
    <AbsoluteFill style={{ background: `radial-gradient(1100px 700px at 50% 50%, #0b1a2b 0%, ${C.bg} 70%)`, fontFamily: SANS, color: C.txt, alignItems: 'center', justifyContent: 'center', opacity: out }}>
      <Grid />
      <div style={{ textAlign: 'center', opacity: k, transform: `scale(${0.96 + 0.04 * k})` }}>
        <div style={{ fontSize: 170, fontWeight: 800, letterSpacing: -5 }}>Lifeline</div>
        <div style={{ fontSize: 34, color: C.dim, marginTop: -6 }}>Real-time rescue arbiter · QNX OS 8.0</div>
        <div style={{ width: 120 * easeOut((t - 0.8) / 0.8), height: 3, background: C.green, margin: '34px auto 0', boxShadow: `0 0 16px ${C.green}` }} />
        <div style={{ fontSize: 20, color: C.dim, marginTop: 26, fontFamily: MONO, opacity: easeOut((t - 1.0) / 0.6) }}>github.com/RobertoVetere/lifeline-kairo</div>
      </div>
    </AbsoluteFill>
  )
}

export const clampT = clamp01
