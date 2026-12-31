import {
  API_VERSION,
  definePlugin,
  type OptionsForm,
  type Plugin,
  type RunExit,
  type RunSpec,
} from '@souzu/core'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

// What the agent may do without asking (D107). Codex has no per-tool list like claude's
// allowedTools: allowlist is its workspace-write sandbox with nothing approved past it; auto
// has its own reviewer approve; bypass drops the sandbox, which only belongs in a container.
const PERMISSIONS = ['allowlist', 'auto', 'bypass'] as const
type Permissions = (typeof PERMISSIONS)[number]

interface CodexOptions {
  // The CLI to run; tests point it at a stand-in.
  command: string
  model?: string
  // Passed as model_reasoning_effort; which ones a model takes is the model's to say.
  effort?: string
  permissions: Permissions
  // The agent's standing instructions (D77). Codex takes no system prompt on the command line,
  // so they follow the engine's prompt instead of sitting under it.
  appendSystemPrompt?: string
  // Passed to the spawned CLI only.
  env: Record<string, string>
  // false: the agent loads none of the machine's codex config.toml or rules, so a Run does the
  // same on any machine; the login in CODEX_HOME is still used. true: it loads them.
  inheritSettings: boolean
}

// The engine's environment holds the tracker's secrets (.env is loaded into it), and the agent
// must never see them (agent-contract.md). CODEX_HOME is where the CLI keeps its login;
// SSH_AUTH_SOCK lets git over ssh sign in with this machine's ssh-agent (D120).
const PASSED_ENV = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'TMPDIR',
  'LANG',
  'TERM',
  'CODEX_HOME',
  'SSH_AUTH_SOCK',
]

// The run token reaches the facade through this variable, so it is never on the command line.
const TOKEN_ENV = 'SOUZU_MCP_TOKEN'

// How the CLI says a resume id is unknown (codex-cli 0.169.0, exit code 1).
const NO_SESSION = 'no rollout found for thread id'

function parseOptions(raw: unknown): CodexOptions {
  const o = (raw ?? {}) as Record<string, unknown>
  const env = o['env'] ?? {}
  if (
    typeof env !== 'object' ||
    env === null ||
    Object.values(env).some((v) => typeof v !== 'string')
  )
    throw new Error('options.env must map names to strings')
  const auth = o['auth'] ?? 'inherit-login'
  if (auth === 'api-key') {
    if (((env as Record<string, string>)['CODEX_API_KEY'] ?? '') === '')
      throw new Error('options.auth api-key needs options.env.CODEX_API_KEY')
  } else if (auth !== 'inherit-login')
    throw new Error(
      'options.auth must be inherit-login or api-key: a subscription login is the auth.json in CODEX_HOME',
    )
  if (o['allowedTools'] !== undefined)
    throw new Error('options.allowedTools: codex has no per-tool list; set options.permissions')
  const permissions = o['permissions'] ?? 'allowlist'
  if (!PERMISSIONS.includes(permissions as Permissions))
    throw new Error(`options.permissions must be ${PERMISSIONS.join(', ')}`)
  const base = o['appendSystemPrompt']
  if (base !== undefined && typeof base !== 'string')
    throw new Error('options.appendSystemPrompt must be text')
  const model = o['model'] ?? undefined
  if (model !== undefined && model !== null && typeof model !== 'string')
    throw new Error('options.model must be a model name')
  const effort = o['effort'] ?? undefined
  if (effort !== undefined && (typeof effort !== 'string' || effort === ''))
    throw new Error('options.effort must be an effort level, e.g. high')
  const inheritSettings = o['inheritSettings'] ?? false
  if (typeof inheritSettings !== 'boolean')
    throw new Error('options.inheritSettings must be true or false')
  return {
    command: typeof o['command'] === 'string' ? o['command'] : 'codex',
    ...(typeof model === 'string' ? { model } : {}),
    ...(effort === undefined ? {} : { effort: effort as string }),
    permissions: permissions as Permissions,
    ...(base === undefined || base === '' ? {} : { appendSystemPrompt: base }),
    // The key of the way not picked is dropped: the Agents page keeps a secret until replaced.
    env: Object.fromEntries(
      Object.entries(env as Record<string, string>).filter(
        ([k]) => auth === 'api-key' || k !== 'CODEX_API_KEY',
      ),
    ),
    // The machine's setup goes with the machine's login: under a key or a token it is off.
    inheritSettings: inheritSettings && (o['auth'] ?? 'inherit-login') === 'inherit-login',
  }
}

// -c values are TOML; a JSON string is a valid TOML basic string.
const config = (key: string, value: string): string[] => ['-c', `${key}=${JSON.stringify(value)}`]

function codexArgs(options: CodexOptions, spec: RunSpec, resume: string | undefined): string[] {
  return [
    'exec',
    '--json',
    // The workspace is a plain folder until the agent clones into it.
    '--skip-git-repo-check',
    '--cd',
    spec.workspace,
    // The clones souzu keeps, where the agent's worktrees write (D120).
    ...(spec.repos === undefined ? [] : ['--add-dir', spec.repos]),
    ...PERMISSION_ARGS[options.permissions],
    // The rule's, over the agent's own (D195).
    ...((spec.model ?? options.model) === undefined
      ? []
      : ['--model', String(spec.model ?? options.model)]),
    ...((spec.effort ?? options.effort) === undefined
      ? []
      : config('model_reasoning_effort', String(spec.effort ?? options.effort))),
    ...(options.inheritSettings ? [] : ['--ignore-user-config', '--ignore-rules']),
    // Live results, not the cached index codex searches by default (D212).
    ...config('web_search', 'live'),
    // The runner owns this name so it does not merge with the user's board MCP configuration.
    ...config('mcp_servers.souzu_run.url', spec.mcp.url),
    ...config('mcp_servers.souzu_run.bearer_token_env_var', TOKEN_ENV),
    // The run token already scopes this server; approval_policy=never rejects its tools by default.
    ...config('mcp_servers.souzu_run.default_tools_approval_mode', 'approve'),
    ...(resume === undefined ? [] : ['resume', resume]),
    // The prompt comes on stdin.
    '-',
  ]
}

// What the effort list shows when the model's own levels cannot be read.
const FALLBACK_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

interface CachedModel {
  slug?: unknown
  display_name?: unknown
  visibility?: unknown
  supported_reasoning_levels?: { effort?: unknown }[]
}

// The models and each one's effort levels, from the list the CLI keeps in CODEX_HOME
// (models_cache.json, codex-cli 0.175.0), so neither falls behind a new model (D195). The file
// is the CLI's own and may change shape: anything unread leaves the form's own lists.
async function cachedChoices(
  raw: unknown,
): Promise<Record<string, { value: string; label: string }[]>> {
  const o = (raw ?? {}) as Record<string, unknown>
  const env = (o['env'] ?? {}) as Record<string, unknown>
  const home =
    (typeof env['CODEX_HOME'] === 'string' ? env['CODEX_HOME'] : undefined) ??
    process.env['CODEX_HOME'] ??
    join(homedir(), '.codex')
  let models: CachedModel[]
  try {
    const parsed = JSON.parse(await readFile(join(home, 'models_cache.json'), 'utf8')) as {
      models?: unknown
    }
    if (!Array.isArray(parsed.models)) return {}
    models = parsed.models as CachedModel[]
  } catch {
    return {}
  }
  const listed = models.filter(
    (m): m is CachedModel & { slug: string } =>
      typeof m.slug === 'string' && m.visibility === 'list',
  )
  const levels = (m: CachedModel): string[] =>
    (m.supported_reasoning_levels ?? [])
      .map((l) => l.effort)
      .filter((e): e is string => typeof e === 'string')
  const picked = listed.find((m) => m.slug === o['model'])
  // No model picked, or one not listed: every level some listed model takes.
  const efforts = picked === undefined ? [...new Set(listed.flatMap(levels))] : levels(picked)
  return {
    ...(listed.length === 0
      ? {}
      : {
          model: listed.map((m) => ({
            value: m.slug,
            label: typeof m.display_name === 'string' ? m.display_name : m.slug,
          })),
        }),
    ...(efforts.length === 0 ? {} : { effort: efforts.map((e) => ({ value: e, label: e })) }),
  }
}

// Each way of permitting in codex's own flags (D107).
const PERMISSION_ARGS: Record<Permissions, string[]> = {
  allowlist: ['--sandbox', 'workspace-write', ...config('approval_policy', 'never')],
  auto: ['--approve-for-me'],
  bypass: ['--dangerously-bypass-approvals-and-sandbox'],
}

// The official install (github.com/openai/codex), shown when the CLI is missing; souzu never
// runs it itself (D108).
const INSTALL = 'npm install -g @openai/codex'

// What the Agents page asks for (D111).
const FORM: OptionsForm = {
  choices: cachedChoices,
  defaults: { permissions: 'allowlist', auth: 'inherit-login' },
  fields: [
    {
      key: 'permissions',
      label: 'Permissions',
      type: 'select',
      required: true,
      choices: [
        { value: 'allowlist', label: 'Workspace write: anything more refused' },
        { value: 'auto', label: 'Approve for me (--approve-for-me)' },
        { value: 'bypass', label: 'YOLO mode (--yolo), no sandbox: only in a container' },
      ],
    },
    {
      key: 'auth',
      label: 'Sign-in',
      type: 'select',
      required: true,
      choices: [
        { value: 'inherit-login', label: "This machine's codex login" },
        { value: 'api-key', label: 'An OpenAI API key' },
      ],
    },
    {
      key: 'env.CODEX_API_KEY',
      label: 'API key',
      type: 'secret',
      showWhen: { key: 'auth', value: 'api-key' },
      placeholder: 'sk-proj-…',
    },
    {
      key: 'inheritSettings',
      label: "Use this machine's codex setup",
      type: 'boolean',
      showWhen: { key: 'auth', value: 'inherit-login' },
      description:
        "Loads this machine's codex config and rules, MCP servers included, as codex in a terminal does. A Run then differs from machine to machine. The agent gets those servers' tools with your sign-in: a tracker's, such as Atlassian's, lets it move items itself, which the engine cannot stop.",
    },
    {
      key: 'model',
      label: 'Model',
      type: 'select',
      custom: true,
      placeholder: 'the CLI default',
      description:
        'Listed from the models codex last fetched on this machine. One not listed can be typed in.',
    },
    {
      key: 'effort',
      label: 'Effort',
      type: 'select',
      custom: true,
      choices: FALLBACK_EFFORTS.map((e) => ({ value: e, label: e })),
      placeholder: 'the CLI default',
      description: 'Each model takes its own levels; one it does not take fails the Run.',
    },
    {
      key: 'appendSystemPrompt',
      label: 'Base prompt',
      type: 'textarea',
      placeholder: 'Reply in Traditional Chinese.\nRun pnpm check before you finish.',
      description: "This agent's standing instructions, after every rule's prompt.",
    },
  ],
}

function agentEnv(options: CodexOptions): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of PASSED_ENV) {
    const v = process.env[key]
    if (v !== undefined) env[key] = v
  }
  return Object.assign(env, options.env)
}

const plugin: Plugin = definePlugin({
  name: '@souzu/codex-cli',
  apiVersion: API_VERSION,
  forms: { runner: FORM },
  runner: (_ctx, raw) => {
    const options = parseOptions(raw)
    return {
      async doctor() {
        const version = spawnSync(options.command, ['--version'], {
          env: agentEnv(options),
          encoding: 'utf8',
        })
        if (version.error !== undefined || version.status !== 0)
          return [
            {
              level: 'error',
              message: `${options.command} does not run: ${version.error?.message ?? `--version exited with ${String(version.status)}`}`,
              fix: INSTALL,
            },
          ]
        return []
      },

      start(spec) {
        const log = createWriteStream(spec.logPath, { flags: 'a' })
        const env = Object.assign(agentEnv(options), {
          SOUZU_RUN_ID: spec.runId,
          SOUZU_TARGET: spec.target,
          SOUZU_WORKSPACE: spec.workspace,
          ...(spec.repos === undefined ? {} : { SOUZU_REPOS: spec.repos }),
          [TOKEN_ENV]: spec.mcp.token,
        })
        // Until its output closes: the CLI can exit before what it started, which is still to end.
        let child: ChildProcess | undefined
        let stopped = false

        const once = (resume: string | undefined) =>
          new Promise<{ exit: RunExit; stderr: string }>((resolve) => {
            let stderr = ''
            let buffered = ''
            // Its own process group, so terminate reaches whatever the CLI started too.
            const proc = spawn(options.command, codexArgs(options, spec, resume), {
              cwd: spec.workspace,
              env,
              detached: true,
              stdio: ['pipe', 'pipe', 'pipe'],
            })
            child = proc
            if (proc.pid !== undefined) spec.onSpawn(proc.pid)
            proc.stdin.on('error', () => {})
            proc.stdin.end(
              options.appendSystemPrompt === undefined
                ? spec.prompt
                : `${spec.prompt}\n\n${options.appendSystemPrompt}`,
            )
            proc.stdout.setEncoding('utf8').on('data', (chunk: string) => {
              log.write(chunk)
              spec.onActivity()
              buffered += chunk
              const lines = buffered.split('\n')
              buffered = lines.pop() ?? ''
              // Codex names the session itself, in the first event, rather than taking one.
              for (const line of lines) {
                if (!line.includes('thread.started')) continue
                try {
                  const event = JSON.parse(line) as { type?: string; thread_id?: unknown }
                  if (event.type === 'thread.started' && typeof event.thread_id === 'string')
                    spec.onSession(event.thread_id)
                } catch {
                  // Not an event line.
                }
              }
            })
            proc.stderr.setEncoding('utf8').on('data', (chunk: string) => {
              stderr += chunk
              log.write(chunk)
              spec.onActivity()
            })
            proc.on('error', (e) => {
              log.write(`could not start ${options.command}: ${e.message}\n`)
              resolve({ exit: { code: null, signal: null }, stderr })
            })
            proc.on('close', (code, signal) => {
              child = undefined
              resolve({ exit: { code, signal }, stderr })
            })
          })

        const exit = (async (): Promise<RunExit> => {
          let result = await once(spec.resume)
          // The session is gone (cleared, another machine): start over rather than fail,
          // since the tracker holds what the agent needs (data-model.md).
          if (!stopped && spec.resume !== undefined && result.stderr.includes(NO_SESSION))
            result = await once(undefined)
          await new Promise((resolve) => log.end(resolve))
          return result.exit
        })()

        return {
          exit,
          terminate(signal) {
            stopped = true
            if (child?.pid === undefined) return
            try {
              process.kill(-child.pid, signal)
            } catch {
              // Already gone.
            }
          },
        }
      },
    }
  },
})

export default plugin
