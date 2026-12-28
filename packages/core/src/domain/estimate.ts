// How a board says how big an item is (D236). What is kept, and what Jira gets, is always the
// number of points: a scale only names some of them, so changing it loses nothing.
export interface EstimateStep {
  label: string
  points: number
}
export type EstimateScale = 'points' | 'sizes' | 'off' | readonly EstimateStep[]

const POINTS: readonly EstimateStep[] = [1, 2, 3, 5, 8, 13].map((points) => ({
  label: String(points),
  points,
}))
const SIZES: readonly EstimateStep[] = [
  { label: 'XS', points: 1 },
  { label: 'S', points: 2 },
  { label: 'M', points: 3 },
  { label: 'L', points: 5 },
  { label: 'XL', points: 8 },
]

export const MOST_POINTS = 1000
const isPoints = (n: number): boolean => Number.isFinite(n) && n >= 0 && n <= MOST_POINTS

// What an item can be estimated at, smallest first; none when the board does not estimate.
export function estimateSteps(scale: EstimateScale | undefined): readonly EstimateStep[] {
  if (scale === undefined || scale === 'points') return POINTS
  if (scale === 'sizes') return SIZES
  return scale === 'off' ? [] : scale
}

// The name the scale has for this many points, else the number itself, as for one set in Jira.
export const estimateLabel = (points: number, steps: readonly EstimateStep[]): string =>
  steps.find((s) => s.points === points)?.label ?? String(points)

// The points someone means by a number or by one of the scale's names.
export function pointsFrom(
  given: string | number,
  steps: readonly EstimateStep[],
): number | undefined {
  const text = String(given).trim()
  const named = steps.find((s) => s.label.toLowerCase() === text.toLowerCase())
  if (named !== undefined) return named.points
  return text !== '' && isPoints(Number(text)) ? Number(text) : undefined
}

// A scale of one's own as typed: "1, 2, 4" or "S=1, M=3, L=8". A string back says what is wrong.
export function parseSteps(text: string): EstimateStep[] | string {
  const steps: EstimateStep[] = []
  for (const part of text.split(/[,，\n]/).map((p) => p.trim())) {
    if (part === '') continue
    const [label = '', value = label] = part.split('=').map((p) => p.trim())
    steps.push({ label, points: value === '' ? NaN : Number(value) })
  }
  return checkSteps(steps) ?? steps.sort((a, b) => a.points - b.points)
}
export const stepsText = (steps: readonly EstimateStep[]): string =>
  steps.map((s) => (s.label === String(s.points) ? s.label : `${s.label}=${s.points}`)).join(', ')

function checkSteps(steps: readonly EstimateStep[]): string | undefined {
  if (steps.length === 0 || steps.length > 20) return 'a scale has 1 to 20 steps'
  for (const { label, points } of steps) {
    if (label === '' || label.length > 12) return `"${label}" is not a name of 1 to 12 letters`
    if (!isPoints(points))
      return `${label} needs its points, a number from 0 to ${MOST_POINTS}, such as ${label}=3`
  }
  if (new Set(steps.map((s) => s.label.toLowerCase())).size < steps.length)
    return 'two steps have the same name'
  if (new Set(steps.map((s) => s.points)).size < steps.length)
    return 'two steps have the same points'
  return undefined
}

// A scale as saved or sent. undefined is the default; a string back says what is wrong.
export function readScale(value: unknown): { scale?: EstimateScale } | string {
  if (value === undefined || value === null || value === 'points') return {}
  if (value === 'sizes' || value === 'off') return { scale: value }
  if (typeof value === 'string') {
    const steps = parseSteps(value)
    return typeof steps === 'string' ? steps : { scale: steps }
  }
  if (!Array.isArray(value)) return 'estimates is points, sizes, off or a list of steps'
  const steps = value.map((s: unknown): EstimateStep => {
    const { label, points } = (s ?? {}) as { label?: unknown; points?: unknown }
    return {
      label: typeof label === 'string' ? label.trim() : '',
      points: typeof points === 'number' ? points : NaN,
    }
  })
  const wrong = checkSteps(steps)
  return wrong ?? { scale: steps.sort((a, b) => a.points - b.points) }
}
