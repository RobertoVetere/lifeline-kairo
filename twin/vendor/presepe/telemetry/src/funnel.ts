/**
 * The first five minutes: milestones with their target time (seconds since play was pressed).
 * Each game calls `tel.milestone(name)` when it happens; the report says what was late or never happened.
 */

export interface MilestoneTarget {
  readonly name: string
  readonly targetS: number
  readonly label: string
}

export const FIRST_FIVE_MINUTES: readonly MilestoneTarget[] = [
  // Meta VRC Quest.Performance.3 (required): head-tracked graphics within 4 s, or a loading indicator in VR
  { name: 'first_frame', targetS: 4, label: 'Head-tracked graphics (VRC: ≤ 4 s)' },
  { name: 'wow', targetS: 15, label: 'Spectacular entrance' },
  { name: 'first_action', targetS: 30, label: 'First hand action and the world reacts' },
  { name: 'first_reward', targetS: 90, label: 'First achievement with celebration' },
  { name: 'surprise', targetS: 180, label: 'First unexpected twist' },
  { name: 'hook', targetS: 300, label: 'Match finished or a clear goal pulling forward' },
]

export interface FunnelRow {
  readonly name: string
  readonly label: string
  readonly targetS: number
  readonly atS: number | null
  readonly status: 'on_time' | 'late' | 'missed'
}

/** Compares a session's milestones with the targets. `startS` = second at which play was pressed. */
export function funnelReport(
  milestones: Readonly<Record<string, number>>,
  startS = milestones['play'] ?? 0,
  targets: readonly MilestoneTarget[] = FIRST_FIVE_MINUTES,
): FunnelRow[] {
  return targets.map((t) => {
    const raw = milestones[t.name]
    const atS = raw === undefined ? null : Math.round((raw - startS) * 10) / 10
    const status = atS === null ? 'missed' : atS <= t.targetS ? 'on_time' : 'late'
    return { name: t.name, label: t.label, targetS: t.targetS, atS, status }
  })
}
