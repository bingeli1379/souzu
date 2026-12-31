// Undo and Redo on a page (D209, D222): each change keeps how to take it back and how to make
// it again, both as requests, so nothing is kept beyond the page.
export interface Step {
  undo: () => Promise<unknown>
  redo: () => Promise<unknown>
}

// `run` makes one change and says whether it went through; one that did not is dropped. One at
// a time and in order: a key pressed while a change is still on its way waits for it, or it
// would take back the one before.
export function undoSteps(run: (task: () => Promise<unknown>) => Promise<boolean>) {
  const done: Step[] = []
  const undone: Step[] = []
  let last: Promise<unknown> = Promise.resolve()
  async function take(which: keyof Step): Promise<void> {
    const [from, to] = which === 'undo' ? [done, undone] : [undone, done]
    const step = from.pop()
    if (step !== undefined && (await run(step[which]))) to.push(step)
  }
  const queue = (work: () => Promise<void>): Promise<void> => {
    const turn = last.then(work)
    last = turn.catch(() => {})
    return turn
  }
  return {
    // The change is already being made; it settles with its step, or none when it failed.
    record: (making: Promise<Step | undefined>) =>
      queue(async () => {
        const step = await making
        if (step === undefined) return
        done.push(step)
        undone.length = 0
      }),
    undo: () => queue(() => take('undo')),
    redo: () => queue(() => take('redo')),
  }
}

// A dialog over the page has the keys; the assistant beside it does not.
export const isCovered = (): boolean =>
  document.querySelector('[role="dialog"][data-state="open"]') !== null

export const isTyping = (e: KeyboardEvent): boolean =>
  (e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]') != null

// Cmd or Ctrl+Z undoes, with Shift redoes.
export const undoKey = (e: KeyboardEvent): keyof Step | undefined =>
  (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z'
    ? e.shiftKey
      ? 'redo'
      : 'undo'
    : undefined
