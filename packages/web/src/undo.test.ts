import { expect, it } from 'vite-plus/test'
import { undoSteps } from './undo'

it('takes changes back latest first, makes them again, and forgets those undone at a new one', async () => {
  const log: string[] = []
  const step = (name: string) => ({
    undo: async () => log.push(`-${name}`),
    redo: async () => log.push(`+${name}`),
  })
  const steps = undoSteps(async (task) => (await task(), true))
  void steps.record(Promise.resolve(step('a')))
  void steps.record(Promise.resolve(step('b')))
  await steps.undo()
  await steps.undo()
  await steps.undo()
  await steps.redo()
  expect(log).toEqual(['-b', '-a', '+a'])
  void steps.record(Promise.resolve(step('c')))
  await steps.redo()
  await steps.undo()
  expect(log.slice(3)).toEqual(['-c'])
})

it('waits for a change still on its way, and drops what did not go through', async () => {
  const log: string[] = []
  const steps = undoSteps(async (task) => (await task()) !== false)
  const step = (name: string, ok: boolean) => ({
    undo: async () => (log.push(name), ok),
    redo: async () => log.push(`again ${name}`),
  })
  void steps.record(Promise.resolve(step('a', true)))
  void steps.record(Promise.resolve(undefined))
  let arrive: (s: ReturnType<typeof step>) => void = () => {}
  void steps.record(new Promise((resolve) => (arrive = resolve)))
  const both = Promise.all([steps.undo(), steps.undo()])
  arrive(step('b', false))
  await both
  expect(log).toEqual(['b', 'a'])
  await steps.redo()
  await steps.redo()
  expect(log).toEqual(['b', 'a', 'again a'])
})
