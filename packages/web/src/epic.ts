// Each epic keeps one colour, picked from its ref, so cards of the same epic read together
// without asking the tracker for its own colour on every poll (D176). Written out whole so
// Tailwind sees every class.
const EPIC_COLOURS = [
  'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200',
  'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
  'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
  'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
  'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200',
  'bg-lime-100 text-lime-800 dark:bg-lime-950 dark:text-lime-200',
]
export const epicColour = (ref: string) => {
  let hash = 0
  for (const c of ref) hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  return EPIC_COLOURS[hash % EPIC_COLOURS.length]
}
