// The agent behind the docs' screenshots: it works a card the way story.ts says, by the card's
// title, through the same MCP tools a real one gets. What it writes on a card is meant to be
// read, unlike the fake runner's.
import { API_VERSION, definePlugin } from '@souzu/core'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

// The endpoint keeps no session, so one request is one call.
async function callTool({ url, token }, name, args = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  })
  const { result, error } = await res.json()
  const text = result?.content?.[0]?.text ?? error?.message ?? ''
  return { failed: error !== undefined || result.isError === true, text }
}

export default definePlugin({
  name: 'souzu-docs-agent',
  apiVersion: API_VERSION,
  runner: (_ctx, options) => {
    const { cards, chat } = JSON.parse(readFileSync(options.story, 'utf8'))
    return {
      start({ mcp, prompt }) {
        const call = async (name, args) => {
          const { failed, text } = await callTool(mcp, name, args)
          if (failed) throw new Error(`${name}: ${text}`)
          return JSON.parse(text)
        }
        const run = async () => {
          const item = await call('get_item')
          const card = cards[item.title] ?? {}
          const before = await call('list_tasks')
          const report = (verdict, summary) => call('report_result', { verdict, summary })

          if (prompt.includes('Your job: split')) {
            const comments = await call('list_comments')
            const asked = comments.some((c) => c.kind === 'question')
            if (card.question !== undefined && !asked) {
              await call('add_comment', { kind: 'question', body: card.question })
              return report('needs_input', card.questionSummary)
            }
            const refs = []
            if (before.length === 0)
              for (const task of card.tasks ?? [
                { title: 'Build it' },
                { title: 'Cover it with tests' },
              ]) {
                const made = await call('create_task', {
                  title: task.title,
                  body: task.body ?? '',
                  ...(task.manual ? { initialStatus: 'manual' } : {}),
                  ...(refs.length > 0 && !task.manual ? { blockedBy: [refs.at(-1)] } : {}),
                })
                refs.push(made.ref)
              }
            if (card.plan !== undefined)
              await call('add_comment', { kind: 'note', body: card.plan })
            return report(
              'succeeded',
              card.split ?? 'Split into tasks, in the order they build on each other.',
            )
          }

          if (
            card.failsOnce &&
            !(await call('list_comments')).some((c) => c.body.includes(card.failsOnce))
          )
            return report('failed', card.failsOnce)
          const open = before.filter((t) => t.status === 'to-do')
          for (const [i, task] of open.entries()) {
            const move = (status, reason) =>
              call('set_task_status', { task: task.ref, status, reason })
            await move('in-progress', 'Starting on it.')
            if (i === card.stopsAt) {
              if (card.asks !== undefined) await call('ask_permission', card.asks)
              await new Promise(() => {})
            }
            await move('in-review', 'Built it, checking the work.')
            await move('done', 'The tests pass.')
          }
          if (before.some((t) => t.status === 'manual'))
            return report('blocked_manual', card.done ?? 'Only the manual task is left.')
          if (card.note !== undefined)
            await call('add_comment', { kind: 'note', body: card.note.replace('{ref}', item.ref) })
          return report('succeeded', card.done ?? 'Every task is done and the branch is pushed.')
        }
        let end = () => {}
        const exit = Promise.race([
          run().then(
            () => ({ code: 0, signal: null }),
            (e) => {
              console.error(e)
              return { code: 1, signal: null }
            },
          ),
          new Promise((resolve) => (end = resolve)),
        ])
        return { exit, terminate: (signal) => end({ code: null, signal }) }
      },
      chat(spec) {
        const turn = async () => {
          spec.onEvent({ type: 'session', id: spec.resume ?? 'docs' })
          for (const step of chat[spec.message] ?? []) {
            await sleep(100)
            if (step.text !== undefined) spec.onEvent({ type: 'text', text: step.text })
            else if (step.web !== undefined) spec.onEvent({ type: 'tool', name: step.web })
            else {
              spec.onEvent({ type: 'tool', name: `mcp__souzu__${step.tool}` })
              await callTool(spec.mcp, step.tool, step.input)
            }
          }
          return {}
        }
        return { done: turn(), stop: () => {} }
      },
    }
  },
})
