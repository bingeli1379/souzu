import type { StationColour } from '@souzu/core'

// Every colour the board paints with, one set per hue: soft for a badge, outline for a badge
// that sits beside a soft one, solid for a bar or a swatch. Written out whole so Tailwind sees
// every class. The hues are listed so that neighbours sit far apart: whatever takes colours by
// its place in a list never puts two alike side by side.
const HUES = {
  red: {
    soft: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
    solid: 'bg-red-500 text-white',
    outline: 'text-red-700 ring-red-300 dark:text-red-300 dark:ring-red-800',
  },
  sky: {
    soft: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
    solid: 'bg-sky-500 text-white',
    outline: 'text-sky-700 ring-sky-300 dark:text-sky-300 dark:ring-sky-800',
  },
  lime: {
    soft: 'bg-lime-100 text-lime-800 dark:bg-lime-950 dark:text-lime-200',
    solid: 'bg-lime-400 text-lime-950',
    outline: 'text-lime-700 ring-lime-300 dark:text-lime-300 dark:ring-lime-800',
  },
  fuchsia: {
    soft: 'bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-950 dark:text-fuchsia-200',
    solid: 'bg-fuchsia-500 text-white',
    outline: 'text-fuchsia-700 ring-fuchsia-300 dark:text-fuchsia-300 dark:ring-fuchsia-800',
  },
  teal: {
    soft: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200',
    solid: 'bg-teal-500 text-white',
    outline: 'text-teal-700 ring-teal-300 dark:text-teal-300 dark:ring-teal-800',
  },
  amber: {
    soft: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
    solid: 'bg-amber-400 text-amber-950',
    outline: 'text-amber-700 ring-amber-300 dark:text-amber-300 dark:ring-amber-800',
  },
  indigo: {
    soft: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200',
    solid: 'bg-indigo-500 text-white',
    outline: 'text-indigo-700 ring-indigo-300 dark:text-indigo-300 dark:ring-indigo-800',
  },
  emerald: {
    soft: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
    solid: 'bg-emerald-500 text-white',
    outline: 'text-emerald-700 ring-emerald-300 dark:text-emerald-300 dark:ring-emerald-800',
  },
  rose: {
    soft: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200',
    solid: 'bg-rose-500 text-white',
    outline: 'text-rose-700 ring-rose-300 dark:text-rose-300 dark:ring-rose-800',
  },
  cyan: {
    soft: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200',
    solid: 'bg-cyan-500 text-white',
    outline: 'text-cyan-700 ring-cyan-300 dark:text-cyan-300 dark:ring-cyan-800',
  },
  yellow: {
    soft: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-200',
    solid: 'bg-yellow-400 text-yellow-950',
    outline: 'text-yellow-700 ring-yellow-300 dark:text-yellow-300 dark:ring-yellow-800',
  },
  violet: {
    soft: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200',
    solid: 'bg-violet-500 text-white',
    outline: 'text-violet-700 ring-violet-300 dark:text-violet-300 dark:ring-violet-800',
  },
  green: {
    soft: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200',
    solid: 'bg-green-500 text-white',
    outline: 'text-green-700 ring-green-300 dark:text-green-300 dark:ring-green-800',
  },
  orange: {
    soft: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200',
    solid: 'bg-orange-500 text-white',
    outline: 'text-orange-700 ring-orange-300 dark:text-orange-300 dark:ring-orange-800',
  },
  blue: {
    soft: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
    solid: 'bg-blue-500 text-white',
    outline: 'text-blue-700 ring-blue-300 dark:text-blue-300 dark:ring-blue-800',
  },
  pink: {
    soft: 'bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-200',
    solid: 'bg-pink-500 text-white',
    outline: 'text-pink-700 ring-pink-300 dark:text-pink-300 dark:ring-pink-800',
  },
  purple: {
    soft: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-200',
    solid: 'bg-purple-500 text-white',
    outline: 'text-purple-700 ring-purple-300 dark:text-purple-300 dark:ring-purple-800',
  },
} as const

type Hue = keyof typeof HUES
const ORDER = Object.keys(HUES) as Hue[]

// Each epic keeps one colour, picked from its ref, so cards of the same epic read together
// without asking the tracker for its own colour on every poll (D176). Outlined, so it reads
// apart from the status badge beside it (D216).
export const epicColour = (ref: string) => {
  let hash = 0
  for (const c of ref) hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  return HUES[ORDER[hash % ORDER.length] as Hue].outline
}

// A roadmap tag's colour: the first tag of the list gets the first, and so on (D209).
export const tagColour = (tags: readonly string[], tag: string) =>
  HUES[ORDER[Math.max(0, tags.indexOf(tag)) % ORDER.length] as Hue].soft

// A status badge, in the colour its station wears (D217).
export const stationColour = (colour: StationColour) => HUES[colour].soft

// A colour as a swatch to pick it by, or a roadmap phase's bar.
export const solidColour = (name: string) =>
  name in HUES ? HUES[name as Hue].solid : 'bg-neutral-400 text-white'
