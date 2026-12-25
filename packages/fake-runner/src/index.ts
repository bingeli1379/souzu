import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {
  API_VERSION,
  definePlugin,
  isRunnable,
  type Plugin,
  type RunExit,
  type TaskNode,
} from '@souzu/core'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

// A stand-in agent for trying the engine without an LLM. It talks to the MCP facade over
// HTTP like a real agent CLI would, so it gets nothing a third-party runner could not.
// A marker in the item's title picks what it does: [fake:<verdict>] reports that verdict when
// the rule has it ([fake:needs_input] asks a question first), [fake:hang] never finishes, and
// [fake:no_tasks] claims success without making any. Anything else splits the item into two
// tasks, unless it already has some, and succeeds; [fake:manual] makes the second one manual.
// [fake:ask] first asks a person whether it may run git push, the way a CLI does through
// ask_permission (D107): allowed, it carries on; denied, it asks a question and reports
// needs_input, and says the call was refused as a CLI would when it exits.
// What its job is it reads off the rule's prompt, the "Your job:" line the templates start
// with, as a real agent would (D109): splitting is the above. Executing ("carry out the
// item's tasks"), it first makes one task, Rework, from the newest note a person left since the
// engine last commented, if any, then walks every task it can run to done and reports
// succeeded, or blocked_manual when manual tasks are left. Dispatched (its target is a task),
// it reads the marker off its task's title instead and only reports, since the engine moves
// the task. On a dispatch rule's notes ("left notes on the item"), it makes the Rework task
// alone. Reviewing ("review the item"), or with no job it knows, it leaves a note and
// reports the rule's first outcome. A rule's model or effort (D195) it only names in a note,
// so a test can see what reached it.
// As the assistant (D205) it does what a real one would with the person's token: reads the
// board with list_board and says how many items are on it. A message "new sprint <name>"
// also tries create_sprint, and says what came back, the refusal included.
const plugin: Plugin = definePlugin({
  name: '@souzu/fake-runner',
  apiVersion: API_VERSION,
  runner: (_ctx, options) => {
    const seconds = (options as { seconds?: unknown }).seconds ?? 3
    if (typeof seconds !== 'number' || seconds < 0)
      throw new Error('options.seconds must be a number of seconds, 0 or more')
    return {
      chat(spec) {
        let stopped = false
        const turn = async (): Promise<{ error?: string }> => {
          const client = new Client({ name: 'souzu-fake-assistant', version: '0.0.0' })
          await client.connect(
            new StreamableHTTPClientTransport(new URL(spec.mcp.url), {
              requestInit: { headers: { Authorization: `Bearer ${spec.mcp.token}` } },
            }),
          )
          try {
            spec.onEvent({ type: 'session', id: spec.resume ?? `fake-${randomUUID()}` })
            const call = async (name: string, args: Record<string, unknown> = {}) => {
              spec.onEvent({ type: 'tool', name: `mcp__souzu__${name}` })
              const res = await client.callTool({ name, arguments: args })
              return {
                failed: res.isError === true,
                text: (res.content as { text: string }[])[0]?.text ?? '',
              }
            }
            // "web ..." plays a turn that read a page first, so its changes wait for the person (D213).
            const web = spec.message.startsWith('web ')
            const message = web ? spec.message.slice(4) : spec.message
            if (web) spec.onEvent({ type: 'tool', name: 'WebFetch' })
            const board = JSON.parse((await call('list_board')).text) as {
              columns: { items: unknown[] }[]
            }
            const count = board.columns.reduce((n, c) => n + c.items.length, 0)
            if (stopped) return {}
            spec.onEvent({ type: 'text', text: `${count} items are on the board.` })
            const sprint = /^new sprint (.+)$/.exec(message)?.[1]
            if (sprint !== undefined) {
              const made = await call('create_sprint', { name: sprint })
              spec.onEvent({
                type: 'text',
                text: made.failed ? `I could not: ${made.text}` : `Created ${sprint}.`,
              })
            }
            return {}
          } finally {
            await client.close()
          }
        }
        const done = sleep(seconds * 100).then(turn, (e: unknown) => ({
          error: e instanceof Error ? e.message : String(e),
        }))
        return {
          done: done.catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) })),
          stop: () => {
            stopped = true
          },
        }
      },
      start(spec) {
        const denials: { tool: string; input: unknown }[] = []
        const run = async (): Promise<void> => {
          const client = new Client({ name: 'souzu-fake-runner', version: '0.0.0' })
          await client.connect(
            new StreamableHTTPClientTransport(new URL(spec.mcp.url), {
              requestInit: { headers: { Authorization: `Bearer ${spec.mcp.token}` } },
            }),
          )
          const call = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
            const res = await client.callTool({ name, arguments: args })
            const text = (res.content as { text: string }[])[0]?.text ?? ''
            if (res.isError === true) throw new Error(`${name}: ${text}`)
            return JSON.parse(text) as T
          }
          try {
            const item = await call<{ ref: string; title: string }>('get_item')
            const job = /Your job: (.*)/.exec(spec.prompt)?.[1] ?? ''
            const mode =
              item.ref !== spec.target
                ? 'dispatch'
                : job.startsWith('split')
                  ? 'split'
                  : job.startsWith("carry out the item's tasks")
                    ? 'execute'
                    : job.startsWith('a person left notes')
                      ? 'notes'
                      : 'review'
            // Dispatched, it works on one task, whose own title carries the marker (D102).
            const { title } =
              mode === 'dispatch'
                ? ((await call<{ ref: string; title: string }[]>('list_tasks')).find(
                    (t) => t.ref === spec.target,
                  ) ?? { title: '' })
                : item
            const marker = /\[fake:([a-z_]+)\]/.exec(title)?.[1]
            if (marker === 'hang') await new Promise(() => {})
            await sleep(seconds * 1000)
            let refused = false
            if (marker === 'ask') {
              const asked = { tool_name: 'Bash', input: { command: 'git push' } }
              const answer = await call<{ behavior: string }>('ask_permission', asked)
              if (answer.behavior !== 'allow') {
                refused = true
                denials.push({ tool: asked.tool_name, input: asked.input })
              }
            }
            // What the rule lets it report, read off the tool as a real agent would.
            const { tools } = await client.listTools()
            const schema = tools.find((t) => t.name === 'report_result')?.inputSchema
            const verdicts =
              (schema?.properties?.['verdict'] as { enum?: string[] } | undefined)?.enum ?? []
            let verdict = refused
              ? 'needs_input'
              : marker !== undefined && verdicts.includes(marker)
                ? marker
                : mode === 'review'
                  ? (verdicts[0] ?? 'failed')
                  : 'succeeded'
            if (mode === 'review')
              await call('add_comment', {
                kind: 'note',
                body: `The fake runner reviewed this and says ${verdict}.`,
              })
            if (verdict === 'needs_input')
              await call('add_comment', {
                kind: 'question',
                body: 'The fake runner asks: what should this do?',
              })
            // What a person wrote since the engine reported on the last run.
            const rework = async (): Promise<void> => {
              const comments =
                await call<{ author: string; kind: string; body: string }[]>('list_comments')
              const since = comments.findLastIndex((c) => c.author === 'engine')
              const note = comments
                .slice(since + 1)
                .findLast((c) => c.author === 'human' && c.kind === 'note')
              if (note !== undefined)
                await call('create_task', { title: 'Rework', body: note.body })
            }
            if (verdict === 'succeeded' && mode === 'execute') {
              await rework()
              let tasks = await call<TaskNode[]>('list_tasks')
              for (let next = tasks.find((t) => isRunnable(t, tasks)); next !== undefined;) {
                for (const [status, reason] of [
                  ['in-progress', 'Starting on it.'],
                  ['in-review', 'Built it; checking the work.'],
                  ['done', 'The check passed.'],
                ])
                  await call('set_task_status', { task: next.ref, status, reason })
                tasks = await call<TaskNode[]>('list_tasks')
                next = tasks.find((t) => isRunnable(t, tasks))
              }
              if (tasks.some((t) => t.status === 'manual')) verdict = 'blocked_manual'
            } else if (verdict === 'succeeded' && mode === 'notes') {
              await rework()
            } else if (mode === 'dispatch') {
              // Nothing to build: the engine moves the task by the verdict.
            } else if (verdict === 'succeeded' && marker !== 'no_tasks') {
              // Splitting again after being sent back keeps what is there (D30).
              if ((await call<unknown[]>('list_tasks')).length === 0) {
                const first = await call<{ ref: string }>('create_task', {
                  title: 'Prepare',
                  body: 'Made by the fake runner.',
                })
                await call('create_task', {
                  title: 'Build',
                  body: 'Made by the fake runner.',
                  blockedBy: [first.ref],
                  ...(marker === 'manual' ? { initialStatus: 'manual' } : {}),
                })
              }
            }
            await call('report_result', {
              verdict,
              summary: `The fake runner reported ${verdict}.`,
            })
          } finally {
            await client.close()
          }
        }
        let killed: (exit: RunExit) => void = () => {}
        // A real CLI that hits an error exits non-zero; so does this one. RUN_CANCELLED is one.
        const exit = Promise.race([
          run().then(
            (): RunExit => ({
              code: 0,
              signal: null,
              ...(denials.length > 0 ? { denials } : {}),
              ...(spec.model === undefined && spec.effort === undefined
                ? {}
                : {
                    notes: [
                      `ran on the rule's model ${spec.model ?? "(the agent's)"} and effort ${spec.effort ?? "(the agent's)"}`,
                    ],
                  }),
            }),
            (e: unknown): RunExit => {
              console.error(`fake runner on ${spec.target}: ${String(e)}`)
              return { code: 1, signal: null }
            },
          ),
          new Promise<RunExit>((resolve) => (killed = resolve)),
        ])
        // In-process, so either signal ends it at once: what a process does on SIGTERM is
        // the real runner's to show (S8).
        return { exit, terminate: (signal) => killed({ code: null, signal }) }
      },
    }
  },
  forms: {
    runner: {
      fields: [
        {
          key: 'model',
          label: 'Model',
          type: 'select',
          custom: true,
          choices: [
            { value: 'fake-small', label: 'fake-small' },
            { value: 'fake-large', label: 'fake-large' },
          ],
          placeholder: 'none',
        },
        {
          key: 'effort',
          label: 'Effort',
          type: 'select',
          choices: [
            { value: 'low', label: 'low' },
            { value: 'high', label: 'high' },
          ],
          placeholder: 'none',
        },
      ],
    },
  },
})

export default plugin
