import type { Run } from '../../domain/run'
import type { Ref, WorkUnit } from '../../domain/work-unit'
import { InvalidInput } from '../invalid-input'
import { NotFound } from '../not-found'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { logAction } from './log-action'

export interface CreateTaskDeps {
  tracker: TrackerPort
  store: StorePort
}

export interface CreateTaskInput {
  title: string
  body: string
  // to-do for the engine to run, manual for a step a person has to do.
  status: string
  blockedBy: Ref[]
}

const INITIAL = ['to-do', 'manual']

const once = (refs: readonly Ref[]): Ref[] => [...new Set(refs)]

function checked(input: CreateTaskInput): void {
  if (input.title.trim() === '') throw new InvalidInput('title is empty')
  if (!INITIAL.includes(input.status))
    throw new InvalidInput(`a new task starts in ${INITIAL.join(' or ')}`)
}

// A splitting agent adds a task to the item its Run works on.
export async function createTask(
  { tracker, store }: CreateTaskDeps,
  run: Run,
  input: CreateTaskInput,
): Promise<WorkUnit> {
  checked(input)
  const task = await tracker.createTask(run.target, {
    title: input.title.trim(),
    body: input.body,
    status: input.status,
    origin: 'splitter',
    blockedBy: once(input.blockedBy),
  })
  await store.bumpProduced(run.id, 'tasks')
  return task
}

// A person adds a task by hand, as they change one: only while no agent works on the item,
// which an agent already reading its tasks would not notice (D86, D181).
export async function addTask(
  { tracker, store }: CreateTaskDeps,
  item: Ref,
  input: CreateTaskInput,
): Promise<WorkUnit> {
  checked(input)
  if ((await tracker.get(item)).kind !== 'item') throw new NotFound(`${item} is not an item`)
  if ((await store.liveRuns()).some((r) => r.item === item))
    throw new InvalidInput(`an agent is working on ${item}; stop it before adding a task`)
  const task = await tracker.createTask(item, {
    title: input.title.trim(),
    body: input.body,
    status: input.status,
    origin: 'human',
    blockedBy: once(input.blockedBy),
  })
  await logAction(tracker, item, `Added the task ${task.ref} **${task.title}**.`)
  return task
}
