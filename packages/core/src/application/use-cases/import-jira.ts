import { plansWork, type Account } from '../../domain/account'
import { readJiraExport, type ExportedIssue } from '../../domain/jira-export'
import { wikiToMarkdown } from '../../domain/jira-wiki'
import type { Rule } from '../../domain/rule'
import { runningStatus } from '../../domain/rule'
import { upcoming } from '../../domain/sprint'
import type { Ref } from '../../domain/work-unit'
import type { Workflow } from '../../domain/workflow'
import { Forbidden } from '../forbidden'
import { InvalidInput } from '../invalid-input'
import { CRITERIA } from '../local-criteria'
import { matchStatuses } from '../match-statuses'
import { NotFound } from '../not-found'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'

// Bringing the cards of a Jira export over to a board that keeps its own (D229). The file does
// not say which type is an epic or what a status means here, so a person looks over a guess.
export type ImportAs = 'item' | 'epic' | 'task' | 'skip'
// A field that holds acceptance criteria, by the names people give it.
const IS_CRITERIA = /acceptance|\bAC\b|驗收/i
const KINDS: readonly string[] = ['item', 'epic', 'task', 'skip'] satisfies ImportAs[]

export interface JiraImportPlan {
  types: { name: string; count: number; as: ImportAs }[]
  // Which station each status of the file goes to.
  statuses: { name: string; count: number; to: string }[]
  // Custom fields with text in them; those picked go under the description by their name,
  // or as the acceptance criteria where the board keeps them (D232).
  fields: { name: string; count: number; picked: boolean }[]
  // Refs already on this board: left alone.
  existing: Ref[]
  // Dates that could not be read, and are left out.
  unread: number
}

export interface JiraImportChoices {
  csv: string
  types: Readonly<Record<string, string>>
  statuses: Readonly<Record<string, string>>
  fields: readonly string[]
  to: 'board' | 'backlog'
}

export interface JiraImported {
  epics: number
  items: Ref[]
  tasks: Ref[]
  existing: Ref[]
  // What went wrong with a card; the others are in.
  failed: { ref: Ref; reason: string }[]
  // People in the file nobody here is named as: their cards are assigned to nobody.
  unknown: string[]
  // The engine was paused so agents do not start on what just came in.
  paused: boolean
}

interface Deps {
  tracker: TrackerPort
  store: StorePort
}

const EPICS = ['epic', '大型工作']
const SUBTASKS = ['sub-task', 'subtask', '子任務']
const ENGLISH: Record<string, string> = {
  待辦事項: 'To Do',
  進行中: 'In Progress',
  審核中: 'In Review',
  完成: 'Done',
}

function read(tracker: TrackerPort, actor: Account, csv: string) {
  if (!plansWork(actor)) throw new Forbidden('only an admin or a maintainer imports cards')
  if (tracker.takesRefs !== true)
    throw new InvalidInput(
      "this board's cards live in its tracker already: import into a board that keeps its own",
    )
  const found = readJiraExport(csv)
  if (found.missing.length > 0)
    throw new InvalidInput(
      `this is no Jira export in English or Traditional Chinese: it has no column ${found.missing.join(', ')}. In Jira, export the list of issues as CSV with all fields`,
    )
  if (found.issues.length === 0) throw new InvalidInput('the file has no issues')
  return found
}

const counted = (values: readonly string[]): Map<string, number> => {
  const counts = new Map<string, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return counts
}

// By its name where that is known, else by where its issues sit: under one that is itself
// under another makes a sub-task, over one that has some of its own makes an epic.
function guessType(name: string, issues: readonly ExportedIssue[]): ImportAs {
  if (EPICS.includes(name.toLowerCase())) return 'epic'
  if (SUBTASKS.includes(name.toLowerCase())) return 'task'
  const byRef = new Map(issues.map((i) => [i.ref, i]))
  const parentOf = (i: ExportedIssue) => (i.parent === undefined ? undefined : byRef.get(i.parent))
  if (issues.some((i) => i.type === name && parentOf(i)?.parent !== undefined)) return 'task'
  if (
    issues.some((i) => {
      const over = parentOf(i)
      return over !== undefined && parentOf(over)?.type === name
    })
  )
    return 'epic'
  return 'item'
}

async function onBoard(tracker: TrackerPort, refs: readonly Ref[]): Promise<Ref[]> {
  const found = await Promise.all(
    refs.map((ref) =>
      tracker.get(ref).then(
        () => [ref],
        (e: unknown) => {
          if (e instanceof NotFound) return []
          throw e
        },
      ),
    ),
  )
  return found.flat()
}

export async function planJiraImport(
  { tracker }: Deps,
  workflow: Workflow,
  actor: Account,
  csv: string,
): Promise<JiraImportPlan> {
  const { issues, unread } = read(tracker, actor, csv)
  const { roles } = workflow
  const stations = workflow.statuses.map((s) => ({ key: s.id, name: s.name, aliases: [s.id] }))
  const working = workflow.statuses.find((s) => s.id === 'in-progress')?.id ?? roles.entry
  const types = [...counted(issues.map((i) => i.type))].map(([name, count]) => ({
    name,
    count,
    as: guessType(name, issues),
  }))
  // Epics have no status here.
  const cards = issues.filter((i) => types.find((t) => t.name === i.type)?.as !== 'epic')
  const statuses = [...counted(cards.map((i) => i.status))].map(([name, count]) => {
    const named = matchStatuses([{ id: name, name: ENGLISH[name] ?? name }], stations)[name]
    const group = cards.find((i) => i.status === name)?.group
    const to =
      named ??
      (group === 'done'
        ? (roles.done ?? roles.entry)
        : group === 'in-progress'
          ? working
          : roles.entry)
    return { name, count, to }
  })
  const fields = [...counted(issues.flatMap((i) => Object.keys(i.fields)))].map(
    ([name, count]) => ({
      name,
      count,
      picked: IS_CRITERIA.test(name),
    }),
  )
  return {
    types,
    statuses,
    fields,
    existing: await onBoard(
      tracker,
      issues.map((i) => i.ref),
    ),
    unread,
  }
}

export async function importJira(
  { tracker, store }: Deps,
  flow: { workflow: Workflow; rules: readonly Rule[] },
  actor: Account,
  choices: JiraImportChoices,
): Promise<JiraImported> {
  const { issues } = read(tracker, actor, choices.csv)
  const plan = await planJiraImport({ tracker, store }, flow.workflow, actor, choices.csv)
  const asOf = new Map(
    plan.types.map(({ name, as }) => {
      const picked = choices.types[name] ?? as
      if (!KINDS.includes(picked))
        throw new InvalidInput(`${name} can come in as ${KINDS.join(', ')}, not ${picked}`)
      return [name, picked as ImportAs]
    }),
  )
  const entry = flow.workflow.roles.entry
  const stationOf = (issue: ExportedIssue): string =>
    choices.statuses[issue.status] ??
    plan.statuses.find((s) => s.name === issue.status)?.to ??
    entry
  for (const status of new Set(issues.map(stationOf)))
    if (!flow.workflow.statuses.some((s) => s.id === status))
      throw new InvalidInput(`status "${status}" is not on the board`)

  const existing = new Set(plan.existing)
  const fresh = (as: ImportAs) =>
    issues.filter((i) => asOf.get(i.type) === as && !existing.has(i.ref))
  const items = fresh('item')

  // Before the first card is there: agents would start on it within a poll.
  const watched = new Set(flow.rules.flatMap((r) => [r.watch, runningStatus(r)]))
  const paused =
    choices.to === 'board' &&
    items.some((i) => watched.has(stationOf(i))) &&
    !(await store.isPaused())
  if (paused) await store.setPaused(true)

  const failed: JiraImported['failed'] = []
  const attempt = async (ref: Ref, work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work()
      return true
    } catch (e) {
      failed.push({ ref, reason: e instanceof Error ? e.message : String(e) })
      return false
    }
  }

  const epicOf = new Map<Ref, Ref>()
  let epics = 0
  const open = (await tracker.epics?.()) ?? []
  for (const issue of issues.filter((i) => asOf.get(i.type) === 'epic'))
    await attempt(issue.ref, async () => {
      let epic = open.find((e) => e.title === issue.title)
      if (epic === undefined) {
        if (tracker.createEpic === undefined) throw new InvalidInput('this board has no epics')
        epic = await tracker.createEpic(issue.title)
        open.push(epic)
        epics++
      }
      epicOf.set(issue.ref, epic.ref)
    })

  const people = (await tracker.people?.()) ?? []
  const unknown = new Set<string>()
  // On a board that keeps acceptance criteria apart, theirs go there rather than under the
  // description (D232). Only items have them.
  const apart = (name: string): boolean => tracker.keepsSections === true && IS_CRITERIA.test(name)
  const bodyOf = (issue: ExportedIssue, fields: readonly string[]): string =>
    [
      issue.body,
      ...fields.flatMap((name) => {
        const value = issue.fields[name]
        return value === undefined ? [] : [`## ${name}\n\n${wikiToMarkdown(value)}`]
      }),
    ]
      .filter((part) => part !== '')
      .join('\n\n')
  const under = choices.fields.filter((name) => !apart(name))
  const criteriaOf = (issue: ExportedIssue): string =>
    choices.fields
      .filter(apart)
      .flatMap((name) => issue.fields[name] ?? [])
      .map(wikiToMarkdown)
      .join('\n\n')
  const comment = async (issue: ExportedIssue): Promise<void> => {
    for (const c of issue.comments) {
      const from = [c.by, c.on].filter((v) => v !== undefined).join(', ')
      await tracker.addComment({
        target: issue.ref,
        author: 'human',
        kind: 'note',
        body: `*From Jira${from === '' ? '' : `: ${from}`}*\n\n${c.body}`,
      })
    }
  }

  // The board shows the next sprint while none is under way, as for a card made there (D234).
  const next = choices.to === 'board' ? upcoming((await tracker.sprints?.()) ?? []) : undefined
  const made: Ref[] = []
  for (const issue of items) {
    const { ref } = issue
    const done = await attempt(ref, async () => {
      await tracker.createItem({
        ref,
        title: issue.title,
        body: bodyOf(issue, under),
        status: stationOf(issue),
        ...(choices.to === 'backlog' ? { backlog: true } : {}),
      })
      made.push(ref)
      const criteria = criteriaOf(issue)
      if (criteria !== '')
        await tracker.updateItem(ref, (await tracker.get(ref)).version, {
          sections: { [CRITERIA.id]: criteria },
        })
      if (choices.to === 'backlog') await tracker.moveToSprint?.([ref], undefined)
      else if (next !== undefined) await tracker.moveToSprint?.([ref], next.id)
      const epic = issue.parent === undefined ? undefined : epicOf.get(issue.parent)
      if (epic !== undefined) await tracker.setEpic?.(ref, epic)
      if (issue.dueDate !== undefined) await tracker.setDueDate?.(ref, issue.dueDate)
      if (issue.estimate !== undefined) await tracker.setEstimate?.(ref, issue.estimate)
      for (const label of issue.labels) await tracker.addLabel(ref, label)
      if (issue.assignee !== undefined) {
        const who = issue.assignee.toLowerCase()
        const named = people.filter((p) => p.name.toLowerCase() === who)
        if (named.length === 1) await tracker.assign?.(ref, named[0]?.id)
        else unknown.add(issue.assignee)
      }
      await comment(issue)
    })
    if (done) existing.add(ref)
  }

  const tasks: Ref[] = []
  for (const issue of fresh('task'))
    await attempt(issue.ref, async () => {
      if (
        issue.parent === undefined ||
        !(made.includes(issue.parent) || existing.has(issue.parent))
      )
        throw new InvalidInput('the card it belongs to is neither in the file nor on the board')
      await tracker.createTask(issue.parent, {
        ref: issue.ref,
        title: issue.title,
        body: bodyOf(issue, choices.fields),
        // One someone is on in Jira is theirs: to do would hand it to an agent.
        status:
          issue.group === 'done' || stationOf(issue) === flow.workflow.roles.done
            ? 'done'
            : issue.group === 'in-progress'
              ? 'manual'
              : 'to-do',
        origin: 'human',
        blockedBy: [],
      })
      tasks.push(issue.ref)
      await comment(issue)
    })
  return {
    epics,
    items: made,
    tasks,
    existing: plan.existing,
    failed,
    unknown: [...unknown],
    paused,
  }
}
