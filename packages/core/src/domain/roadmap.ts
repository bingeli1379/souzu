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
}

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
