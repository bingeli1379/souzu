import { TASK_STATUS_DISPLAY } from './status'

// A station is one item status as the person lists it. Board order is list order.
export interface Station {
  id: string
  name: string
  // Set when the station waits for a person. Whether the engine handles it comes from the
  // rules, never from here: a station marked for the engine with no rule on it would lie.
  handledBy?: 'person'
  // What its status badge wears on the board (D217).
  colour: StationColour
  // Working days an item can sit here before its card says so (D219). Unset: never.
  staleAfterDays?: number
  // Where a person can send the item from here, one button each, the last the main one. The
  // board labels a button with the station it goes to (D82, D87).
  outcomes: readonly string[]
}

// The colours a station can wear, listed so neighbours sit far apart: stations given colours
// in list order never put two alike side by side (D217).
export const STATION_COLOURS = [
  'red',
  'sky',
  'lime',
  'fuchsia',
  'teal',
  'amber',
  'indigo',
  'emerald',
  'rose',
  'cyan',
  'yellow',
  'violet',
  'green',
  'orange',
  'blue',
  'pink',
  'purple',
] as const
export type StationColour = (typeof STATION_COLOURS)[number]

// A colour for a station that has none: the first no station wears, or once every one is
// taken, the one worn least.
export function freeColour(taken: readonly string[]): StationColour {
  const worn = (c: string) => taken.filter((t) => t === c).length
  return STATION_COLOURS.reduce((best, c) => (worn(c) < worn(best) ? c : best))
}

// Every station's colour: its own, or a free one handed out in list order, so a flow saved
// before stations had colours still shows each status in its own (D217).
export function stationColours(stations: readonly { colour?: string }[]): StationColour[] {
  const taken = stations.flatMap((s) => (s.colour === undefined ? [] : [s.colour]))
  return stations.map((s) => {
    if (s.colour !== undefined) return s.colour as StationColour
    const colour = freeColour(taken)
    taken.push(colour)
    return colour
  })
}

// The stations code has a use for, by what it uses them for rather than by name.
export interface Roles {
  // New items start here.
  entry: string
  // Where a rule's failed, needs_input and max_attempts go unless it says otherwise.
  failure: string
  // Where finished items are: their workspaces are removed (D120).
  // Unset, no station is.
  done?: string
  // Where an item in a tracker status no station is keyed to shows up (D134). Unset: where new
  // items start.
  unmapped?: string
}

export interface Workflow {
  statuses: readonly Station[]
  roles: Roles
}

export const DEFAULT_WORKFLOW: Workflow = {
  statuses: [
    // Nobody has picked it up yet; a person drags it to refining to start (D113).
    { id: 'to-do', name: 'To Do', colour: 'sky', outcomes: [] },
    { id: 'refining', name: 'Refining', colour: 'violet', outcomes: [] },
    { id: 'ready-to-split', name: 'Ready to Split', colour: 'lime', outcomes: [] },
    { id: 'splitting', name: 'Splitting', colour: 'fuchsia', outcomes: [] },
    {
      id: 'needs-answers',
      name: 'Needs Answers',
      handledBy: 'person',
      staleAfterDays: 3,
      colour: 'amber',
      outcomes: [],
    },
    {
      id: 'split-review',
      name: 'Split Review',
      handledBy: 'person',
      staleAfterDays: 3,
      colour: 'teal',
      outcomes: ['refining', 'in-progress'],
    },
    { id: 'in-progress', name: 'In Progress', staleAfterDays: 3, colour: 'indigo', outcomes: [] },
    {
      id: 'in-review',
      name: 'In Review',
      handledBy: 'person',
      staleAfterDays: 3,
      colour: 'orange',
      outcomes: ['in-progress', 'done'],
    },
    // Auto-resume moves it on once a person has done the manual tasks.
    {
      id: 'blocked',
      name: 'Blocked',
      handledBy: 'person',
      staleAfterDays: 3,
      colour: 'red',
      outcomes: [],
    },
    { id: 'done', name: 'Done', colour: 'emerald', outcomes: [] },
  ],
  roles: { entry: 'to-do', failure: 'blocked', done: 'done' },
}

// The display name of a station that gives none: its id in Title Case.
export const defaultStationName = (id: string): string =>
  id
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')

// How a status reads in a comment: its display name in bold, so a status never blends into
// the sentence around it (D82). Comments live in the tracker, so this is markdown Jira shows
// too.
export type StatusNames = (status: string) => string

export const itemStatusNames =
  (workflow: Workflow): StatusNames =>
  (status) =>
    `**${workflow.statuses.find((s) => s.id === status)?.name ?? status}**`

export const taskStatusName: StatusNames = (status) =>
  `**${TASK_STATUS_DISPLAY[status] ?? status}**`
