import type { Holiday } from './roadmap'
import { ENGINE_OUTCOMES } from './rule'
import type { Run } from './run'
import { dayOf, workingDaysBetween, type StatusChange } from './status-history'
import type { Workflow } from './workflow'
import type { Ref } from './work-unit'

// How far back the statistics look, this week included (D231).
export const STATISTICS_WEEKS = 8

// The Monday each of the last weeks starts on, this week's last, by the engine's time zone.
export function weekStarts(now: Date): Date[] {
  const back = (now.getDay() + 6) % 7
  return Array.from(
    { length: STATISTICS_WEEKS },
    (_, i) =>
      new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - back - 7 * (STATISTICS_WEEKS - 1 - i),
      ),
  )
}

// Half of them took this long or less. Not the mean: one card forgotten for a month would
// drag it (D231).
export function median(values: readonly number[]): number | undefined {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const upper = sorted[mid]
  const lower = sorted[mid - 1]
  if (upper === undefined) return undefined
  return sorted.length % 2 === 0 && lower !== undefined ? (lower + upper) / 2 : upper
}

export interface WeekDone {
  // Its Monday, as YYYY-MM-DD.
  week: string
  refs: Ref[]
}

export interface StayTime {
  status: string
  // The median working days of the stays that ended in these weeks, and how many there were;
  // days is left out with none.
  days?: number
  stays: number
}

export interface FlowTimes {
  weeks: WeekDone[]
  stays: StayTime[]
  // From leaving the first station to done: the median working days, and over how many items.
  toDone: { days?: number; items: number }
  // When the first move between statuses was kept; unset before any was.
  since?: string
}

// What the kept statuses say of the last weeks, or sprints (D235). dated: whether the first entry of an item can be
// trusted when it is all there is. A local tracker cannot say when a card found in done got
// there, so its time is when souzu first looked, which would put every old card in one week.
export function flowTimes(
  history: Readonly<Record<Ref, readonly StatusChange[]>>,
  workflow: Workflow,
  holidays: readonly Holiday[],
  now: Date,
  dated: boolean,
  // Counts the times from here on; left out, from the first of the weeks.
  countFrom?: Date,
): FlowTimes {
  const starts = weekStarts(now)
  const from = countFrom ?? (starts[0] as Date)
  const { done, entry } = workflow.roles
  const weeks = starts.map((d) => ({ week: dayOf(d), refs: [] as Ref[] }))
  const spent = new Map<string, number[]>()
  const toDone: number[] = []
  let since: string | undefined
  for (const [ref, changes] of Object.entries(history)) {
    changes.forEach((change, i) => {
      const left = changes[i + 1]
      if (left === undefined) return
      if (since === undefined || Date.parse(left.at) < Date.parse(since)) since = left.at
      const until = new Date(left.at)
      if (until < from || until > now) return
      const days = workingDaysBetween(new Date(change.at), until, holidays)
      spent.set(change.status, [...(spent.get(change.status) ?? []), days])
    })
    const last = changes.at(-1)
    if (last === undefined || last.status !== done) continue
    if (changes.length === 1 && !dated) continue
    const finished = new Date(last.at)
    if (finished > now) continue
    weeks[starts.findLastIndex((d) => d <= finished)]?.refs.push(ref)
    if (finished < from) continue
    // Seen first further on: when the work began is not known.
    const began = changes[1]
    if (changes[0]?.status === entry && began !== undefined)
      toDone.push(workingDaysBetween(new Date(began.at), finished, holidays))
  }
  const middle = median(toDone)
  return {
    weeks,
    stays: workflow.statuses
      // Waiting in the first one is a queue, not work that got stuck.
      .filter((s) => s.id !== done && s.id !== entry)
      .map(({ id }) => {
        const days = median(spent.get(id) ?? [])
        return {
          status: id,
          stays: spent.get(id)?.length ?? 0,
          ...(days === undefined ? {} : { days }),
        }
      }),
    toDone: { items: toDone.length, ...(middle === undefined ? {} : { days: middle }) },
    ...(since === undefined ? {} : { since }),
  }
}

export interface RuleRecord {
  rule: string
  // The cards the rule finished with, and those of them it needed one Run for.
  cards: number
  firstTime: number
}

const UNFINISHED: readonly string[] = [...ENGINE_OUTCOMES, 'abandoned']

// How often each rule got a card through in one Run (D231): it neither failed nor stopped to
// ask, and the card never came back to the rule. A Run a person cancelled says nothing of the
// agent, and a card still being worked on is not finished. The rules in the flow come first, in
// its order.
export function ruleRecords(runs: readonly Run[], rules: readonly { id: string }[]): RuleRecord[] {
  const byRule = new Map<string, Map<Ref, Run[]>>(rules.map((r) => [r.id, new Map()]))
  for (const run of runs) {
    if (run.outcome === 'cancelled') continue
    const cards = byRule.get(run.rule) ?? new Map<Ref, Run[]>()
    byRule.set(run.rule, cards)
    cards.set(run.target, [...(cards.get(run.target) ?? []), run])
  }
  return [...byRule].flatMap(([rule, cards]) => {
    const over = [...cards.values()].filter((of) => of.every((r) => r.state === 'finished'))
    if (over.length === 0) return []
    return [
      {
        rule,
        cards: over.length,
        firstTime: over.filter(
          (of) => of.length === 1 && !UNFINISHED.includes(of[0]?.outcome ?? 'abandoned'),
        ).length,
      },
    ]
  })
}
