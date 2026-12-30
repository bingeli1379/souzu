import type { Ref } from './work-unit'

// The roadmap of a board (D206, D208): epics in rows, grouped by category, each with the
// phases it runs through.

// A kind of phase, e.g. Research. Phases point at it by id, so a rename keeps them.
export interface PhaseType {
  id: string
  name: string
  // One of PHASE_COLOURS.
  colour: string
}

export const PHASE_COLOURS = [
  'cyan',
  'amber',
  'indigo',
  'emerald',
  'rose',
  'violet',
  'lime',
  'sky',
] as const

// Days nobody works, drawn on the roadmap and nowhere else. Both days count.
export interface Holiday {
  name: string
  start: string
  end: string
}

export interface Category {
  id: string
  name: string
}

// What a board's roadmap is drawn with, kept in its own settings document.
export interface RoadmapSettings {
  phaseTypes: PhaseType[]
  // What an epic's scope can be marked, e.g. MVP; an epic carries one at most.
  tags: string[]
  // The phase type the bottom row counts at once, e.g. how many epics are in Dev each week.
  counted: string
  holidays: Holiday[]
  // In the order the roadmap shows them.
  categories: Category[]
  // Where a tracker whose epics carry a plan (R4) keeps their categories: labels starting with
  // a prefix, or the project's components. Left out: labels starting with CATEGORY_PREFIX.
  categoriesIn?: { kind: 'labels'; prefix: string } | { kind: 'components' }
}

export const CATEGORY_PREFIX = 'cat:'

// A name as a tracker label, which takes no spaces: CDP Fundation becomes CDP-Fundation.
export const labelOf = (name: string): string => name.trim().replace(/\s+/g, '-')

export const DEFAULT_ROADMAP: RoadmapSettings = {
  phaseTypes: [
    { id: 'research', name: 'Research', colour: 'cyan' },
    { id: 'design', name: 'Design', colour: 'amber' },
    { id: 'dev', name: 'Dev', colour: 'indigo' },
  ],
  tags: ['MVP', 'MMP'],
  counted: 'dev',
  holidays: [],
  categories: [],
}

// A stretch of an epic, both days included, as YYYY-MM-DD.
export interface Phase {
  id: string
  epic: Ref
  type: string
  start: string
  end: string
}

// The place of an epic nobody put in order: after those someone did, as the tracker lists them.
// The largest number every store's integer column holds.
export const UNORDERED = 2_147_483_647

// Where an epic sits on the roadmap; an epic with none is in no category, after the rest.
export interface EpicPlacement {
  epic: Ref
  tag?: string
  category?: string
  // Its place among the epics of its category, smallest first.
  position: number
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

// A calendar day as YYYY-MM-DD, or undefined when it is not one.
export function calendarDay(value: string): string | undefined {
  if (!DAY.test(value)) return undefined
  const at = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== value ? undefined : value
}

const at = (day: string): number => Date.parse(`${day}T00:00:00Z`)

export const addDays = (day: string, days: number): string =>
  new Date(at(day) + days * 86_400_000).toISOString().slice(0, 10)

export const daysFrom = (from: string, to: string): number =>
  Math.round((at(to) - at(from)) / 86_400_000)

// From the first day of the phases to the last; undefined without any.
export function spanOf(phases: readonly Phase[]): { start: string; end: string } | undefined {
  if (phases.length === 0) return undefined
  let start = phases[0]!.start
  let end = phases[0]!.end
  for (const p of phases) {
    if (p.start < start) start = p.start
    if (p.end > end) end = p.end
  }
  return { start, end }
}

// The phases after someone moved their epic's span on the tracker to `to` (roadmap.md, Jira
// sync): both ends by the same days move them all. One end moved in takes along every phase it
// passes, cut at it, and one moved out stretches the phase on that end; a phase wholly passed
// is that one day. Both by different days move them all so the starts meet, then the end as
// alone. Either way the phases span exactly `to`, so nothing is written back over it.
export function fitPhases(phases: readonly Phase[], to: { start: string; end: string }): Phase[] {
  const was = spanOf(phases)
  if (was === undefined) return []
  const shift = (p: Phase, d: number): Phase =>
    d === 0 ? p : { ...p, start: addDays(p.start, d), end: addDays(p.end, d) }
  const toStart = daysFrom(was.start, to.start)
  const toEnd = daysFrom(was.end, to.end)
  if (toStart === toEnd) return phases.map((p) => shift(p, toStart))
  const fromStart = (p: Phase): Phase =>
    p.start === was.start || p.start < to.start
      ? to.start > p.end
        ? { ...p, start: to.start, end: to.start }
        : { ...p, start: to.start }
      : p
  if (toEnd === 0) return phases.map(fromStart)
  const end = addDays(was.end, toStart)
  return phases
    .map((p) => shift(p, toStart))
    .map((p) =>
      p.end === end || p.end > to.end
        ? to.end < p.start
          ? { ...p, start: to.end, end: to.end }
          : { ...p, end: to.end }
        : p,
    )
}
