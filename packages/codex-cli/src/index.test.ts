import { createStatusMap, type RunnerPort, type RunSpec } from '@souzu/core'
import { describeRunnerContract } from '@souzu/testkit'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vite-plus/test'
import plugin from './index'

// Stands in for the codex CLI: records how it was started and what came on stdin, then does
// what FAKE says; leaves-child exits, leaving a child on its output. Events are the ones codex-cli 0.169.0 prints with --json.
const STAND_IN = `#!/usr/bin/env node
const { appendFileSync, writeFileSync } = require('node:fs')
const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const args = process.argv.slice(2)
let stdin = ''
process.stdin.on('data', (c) => (stdin += c))
process.stdin.on('end', () => {
  appendFileSync(process.env.FAKE_OUT, JSON.stringify({ args, env: process.env, cwd: process.cwd(), stdin }) + '\\n')
  if (args.includes('--version')) return console.log('codex-cli 0.169.0')
  const resume = args.indexOf('resume')
  if (process.env.FAKE === 'no-session' && resume !== -1) {
    console.error('Error: thread/resume: thread/resume failed: no rollout found for thread id ' + args[resume + 1] + ' (code -32600)')
    process.exit(1)
  }
  console.log(JSON.stringify({ type: 'thread.started', thread_id: resume === -1 ? randomUUID() : args[resume + 1] }))
  console.log(JSON.stringify({ type: 'turn.started' }))
  if (process.env.FAKE === 'hang') {
    const child = spawn('sleep', ['1000'], { stdio: 'ignore' })
    writeFileSync(process.env.FAKE_OUT + '.child', String(child.pid))
    setInterval(() => {}, 1000)
    return
  }
  if (process.env.FAKE === 'leaves-child') {
    const child = spawn('sleep', ['20'], { stdio: 'inherit' })
    writeFileSync(process.env.FAKE_OUT + '.child', String(child.pid))
    process.exit(0)
  }
  console.log(JSON.stringify({ type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'done' } }))
  console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }))
})
`

const ctx = {
  clock: { now: () => new Date() },
  configDir: '',
  dataDir: '',
  statuses: createStatusMap({}),
}

function setup(fake = '', extra: Record<string, unknown> = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'souzu-codex-')))
  const command = join(dir, 'codex')
  writeFileSync(command, STAND_IN.replace('/usr/bin/env node', process.execPath))
  chmodSync(command, 0o755)
  const out = join(dir, 'out.jsonl')
  const runner = plugin.runner?.(ctx, {
    command,
    ...extra,
    env: { FAKE: fake, FAKE_OUT: out, ...(extra['env'] as object | undefined) },
  }) as RunnerPort
  const sessions: string[] = []
  const spec = (more: Partial<RunSpec> = {}): RunSpec => ({
    runId: 'run-1',
    target: 'T-1',
    workspace: dir,
    mcp: { url: 'http://127.0.0.1:8787/agent-mcp', token: 'secret-token' },
    prompt: 'Split T-1.',
    logPath: join(dir, 'run.log'),
    onActivity: () => {},
    onSession: (id) => sessions.push(id),
    onSpawn: () => {},
    ...more,
  })
  const calls = (): { args: string[]; env: Record<string, string>; cwd: string; stdin: string }[] =>
    readFileSync(out, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as ReturnType<typeof calls>[number])
  return { dir, runner, spec, calls, sessions }
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('codex-cli runner', () => {
  it('runs codex exec in the workspace with the prompt on stdin, the facade and no machine config', async () => {
    const t = setup()
    await t.runner.start(t.spec()).exit
    const [call] = t.calls()
    expect(call?.cwd).toBe(t.dir)
    expect(call?.stdin).toBe('Split T-1.')
    expect(call?.args.slice(0, 2)).toEqual(['exec', '--json'])
    expect(call?.args.at(-1)).toBe('-')
    const args = call?.args.join(' ') ?? ''
    expect(args).toContain(`--cd ${t.dir}`)
    expect(args).toContain('--sandbox workspace-write')
    expect(args).toContain('--ignore-user-config --ignore-rules')
    expect(args).toContain('approval_policy="never"')
    expect(args).toContain('mcp_servers.souzu_run.url="http://127.0.0.1:8787/agent-mcp"')
    expect(args).toContain('mcp_servers.souzu_run.bearer_token_env_var="SOUZU_MCP_TOKEN"')
    expect(args).toContain('mcp_servers.souzu_run.default_tools_approval_mode="approve"')
    expect(args).not.toContain('secret-token')
    expect(call?.env['SOUZU_MCP_TOKEN']).toBe('secret-token')
  })

  it("runs on the rule's model and effort over the agent's, and on the agent's when it sets none (D195)", async () => {
    const t = setup('', { model: 'gpt-6-luna', effort: 'low' })
    await t.runner.start(t.spec({ model: 'gpt-6.3-astra', effort: 'ultra' })).exit
    await t.runner.start(t.spec()).exit
    const [rule, agent] = t.calls().map((c) => c.args.join(' '))
    expect(rule).toContain('--model gpt-6.3-astra')
    expect(rule).toContain('model_reasoning_effort="ultra"')
    expect(agent).toContain('--model gpt-6-luna')
    expect(agent).toContain('model_reasoning_effort="low"')
    const none = setup()
    await none.runner.start(none.spec()).exit
    expect(none.calls()[0]?.args.join(' ')).not.toContain('model_reasoning_effort')
  })

  it('reports the thread codex started as the session, and resumes the one it is given', async () => {
    const t = setup()
    await t.runner.start(t.spec()).exit
    const first = t.sessions[0]
    expect(first).toMatch(/^[0-9a-f-]{36}$/)
    await t.runner.start(t.spec({ resume: first as string })).exit
    const resumed = t.calls()[1]?.args ?? []
    expect(resumed.slice(resumed.indexOf('resume'))).toEqual(['resume', first, '-'])
    expect(t.sessions[1]).toBe(first)
  })

  it("hands the agent its Run and options.env, never the engine's own secrets", async () => {
    process.env['JIRA_API_TOKEN'] = 'tracker-secret'
    try {
      const t = setup('', { model: 'gpt-5', inheritSettings: true })
      await t.runner.start(t.spec()).exit
      const [call] = t.calls()
      expect(call?.env).toMatchObject({ SOUZU_RUN_ID: 'run-1', SOUZU_TARGET: 'T-1' })
      expect(call?.env['JIRA_API_TOKEN']).toBeUndefined()
      const args = call?.args.join(' ') ?? ''
      expect(args).toContain('--model gpt-5')
      expect(args).not.toContain('--ignore-user-config')
    } finally {
      delete process.env['JIRA_API_TOKEN']
    }
  })

  it("lets the agent write in souzu's clones and sign in to git with this machine's ssh-agent (D120)", async () => {
    process.env['SSH_AUTH_SOCK'] = '/tmp/agent.sock'
    try {
      const t = setup('')
      await t.runner.start(t.spec({ repos: '/data/repos' })).exit
      const [call] = t.calls()
      expect(call?.args.join(' ')).toContain('--add-dir /data/repos')
      expect(call?.env).toMatchObject({
        SOUZU_REPOS: '/data/repos',
        SSH_AUTH_SOCK: '/tmp/agent.sock',
      })
      await t.runner.start(t.spec()).exit
      expect(t.calls()[1]?.args).not.toContain('--add-dir')
    } finally {
      delete process.env['SSH_AUTH_SOCK']
    }
  })

  it.each([
    ['auto', ['--approve-for-me'], ['--sandbox', 'approval_policy']],
    ['bypass', ['--dangerously-bypass-approvals-and-sandbox'], ['--sandbox', 'approval_policy']],
  ])('permissions %s passes %j and none of %j', async (permissions, has, hasNot) => {
    const t = setup('', { permissions })
    await t.runner.start(t.spec()).exit
    const args = t.calls()[0]?.args.join(' ') ?? ''
    for (const a of has) expect(args).toContain(a)
    for (const a of hasNot) expect(args).not.toContain(a)
  })

  it("puts the agent's base prompt after the engine's, and drops an API key it is not signed in with", async () => {
    const t = setup('', { appendSystemPrompt: 'Commit when done.' })
    await t.runner.start(t.spec()).exit
    expect(t.calls()[0]?.stdin).toBe('Split T-1.\n\nCommit when done.')
    const kept = setup('', { env: { CODEX_API_KEY: 'k' } })
    await kept.runner.start(kept.spec()).exit
    expect(kept.calls()[0]?.env['CODEX_API_KEY']).toBeUndefined()
  })

  it('passes the selected API key to exec and keeps the machine config off', async () => {
    const t = setup('', {
      auth: 'api-key',
      env: { CODEX_API_KEY: 'agent-key' },
      inheritSettings: true,
    })
    await t.runner.start(t.spec()).exit
    const [call] = t.calls()
    expect(call?.env['CODEX_API_KEY']).toBe('agent-key')
    expect(call?.args).toContain('--ignore-user-config')
  })

  it('ends the whole process tree on terminate', async () => {
    const t = setup('hang')
    const handle = t.runner.start(t.spec())
    const out = join(t.dir, 'out.jsonl.child')
    let child = 0
    for (let i = 0; i < 100 && child === 0; i++) {
      await new Promise((r) => setTimeout(r, 50))
      child = Number(readFileSync(out, { encoding: 'utf8', flag: 'a+' }) || 0)
    }
    expect(alive(child)).toBe(true)
    handle.terminate('SIGTERM')
    expect(await handle.exit).toEqual({ code: null, signal: 'SIGTERM' })
    await new Promise((r) => setTimeout(r, 100))
    expect(alive(child)).toBe(false)
  })

  it('ends what the CLI left behind on its output, and signals nothing once that is over', async () => {
    const t = setup('leaves-child')
    const handle = t.runner.start(t.spec())
    const file = join(t.dir, 'out.jsonl.child')
    await expect.poll(() => existsSync(file), { timeout: 5000 }).toBe(true)
    // The stand-in itself has exited by then.
    await new Promise((r) => setTimeout(r, 300))
    const child = Number(readFileSync(file, 'utf8'))
    expect(alive(child)).toBe(true)
    handle.terminate('SIGTERM')
    expect(await handle.exit).toEqual({ code: 0, signal: null })
    await expect.poll(() => alive(child)).toBe(false)
    const kill = vi.spyOn(process, 'kill')
    handle.terminate('SIGKILL')
    expect(kill).not.toHaveBeenCalled()
    kill.mockRestore()
  })

  it('refuses options it cannot honour', () => {
    const make = (options: unknown) => () => plugin.runner?.(ctx, options)
    expect(make({ auth: 'oauth-token' })).toThrow('options.auth must be inherit-login or api-key')
    expect(make({ auth: 'api-key' })).toThrow('needs options.env.CODEX_API_KEY')
    expect(make({ auth: 'api-key', env: { CODEX_API_KEY: 'k' } })).not.toThrow()
    expect(make({ allowedTools: ['Read'] })).toThrow('set options.permissions')
    expect(make({ permissions: 'open' })).toThrow('options.permissions must be')
    expect(make({ env: { A: 1 } })).toThrow('options.env must map names to strings')
    expect(make({ effort: '' })).toThrow('options.effort must be an effort level')
  })
})

describe('codex-cli form', () => {
  const choices = plugin.forms?.runner?.choices
  const home = (models: unknown): string => {
    const dir = mkdtempSync(join(tmpdir(), 'souzu-codex-home-'))
    writeFileSync(join(dir, 'models_cache.json'), JSON.stringify({ models }))
    return dir
  }
  const levels = (...efforts: string[]) => efforts.map((effort) => ({ effort }))
  const models = [
    {
      slug: 'gpt-6.3-astra',
      display_name: 'GPT-6.3-Astra',
      visibility: 'list',
      supported_reasoning_levels: levels('low', 'ultra'),
    },
    {
      slug: 'gpt-6-luna',
      display_name: 'GPT-6-Luna',
      visibility: 'list',
      supported_reasoning_levels: levels('low', 'max'),
    },
    { slug: 'gpt-5.6-sol', visibility: 'hide', supported_reasoning_levels: levels('persistent') },
  ]

  it('lists the models codex keeps in CODEX_HOME, and the effort levels of the one picked (D195)', async () => {
    const env = { CODEX_HOME: home(models) }
    expect(await choices?.({ env })).toEqual({
      model: [
        { value: 'gpt-6.3-astra', label: 'GPT-6.3-Astra' },
        { value: 'gpt-6-luna', label: 'GPT-6-Luna' },
      ],
      effort: ['low', 'ultra', 'max'].map((e) => ({ value: e, label: e })),
    })
    expect((await choices?.({ env, model: 'gpt-6-luna' }))?.['effort']).toEqual(
      ['low', 'max'].map((e) => ({ value: e, label: e })),
    )
  })

  it("leaves the form's own lists when the CLI's file is missing or not as expected", async () => {
    expect(await choices?.({ env: { CODEX_HOME: join(tmpdir(), 'souzu-no-codex-home') } })).toEqual(
      {},
    )
    expect(await choices?.({ env: { CODEX_HOME: home('not a list') } })).toEqual({})
  })
})

describe('codex-cli doctor', () => {
  it('passes a CLI that runs, and names one that does not', async () => {
    expect(await setup().runner.doctor?.()).toEqual([])
    const missing = plugin.runner?.(ctx, { command: '/nowhere/codex' }) as RunnerPort
    expect((await missing.doctor?.())?.[0]?.message).toContain('/nowhere/codex does not run')
  })
})

describeRunnerContract('codex-cli', async () => ({
  runner: (behavior) => setup(behavior === 'succeed' ? '' : behavior).runner,
  missing: () => plugin.runner?.(ctx, { command: '/nowhere/codex' }) as RunnerPort,
}))
