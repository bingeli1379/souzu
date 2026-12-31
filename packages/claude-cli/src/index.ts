import {
  API_VERSION,
  definePlugin,
  type Denial,
  type DoctorFinding,
  type OptionsForm,
  type Plugin,
  type RunExit,
  type RunHandle,
  type RunnerPort,
  type Connection,
  type RunSpec,
  type ChatHandle,
  type ChatSpec,
} from '@souzu/core'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream, existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { callableSkills, createPluginSet, marketplaceOf } from './plugin-sources'

// What the agent may do without asking (D107): only allowedTools, a person asked about the
// rest; whatever Claude's own classifier lets through; or everything, which only belongs in a
// container.
const PERMISSIONS = ['allowlist', 'auto', 'bypass'] as const
type Permissions = (typeof PERMISSIONS)[number]

// What --effort takes (claude 2.1.345). Left out, the CLI's own.
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
type Effort = (typeof EFFORTS)[number]

// The aliases the CLI turns into the newest model of each kind, so the list keeps up by itself.
const MODEL_ALIASES = ['fable', 'opus', 'sonnet', 'haiku']

interface ClaudeOptions {
  // The CLI to run; tests point it at a stand-in.
  command: string
  model?: string
  effort?: Effort
  permissions: Permissions
  // Tools allowed on top of the souzu MCP tools, in Claude Code's own syntax, e.g.
  // "Read", "Bash(git:*)". Under allowlist anything else waits for a person on the board.
  allowedTools: string[]
  // Claude Code settings passed with --settings, e.g. hooks and permissions.deny (D107).
  settings?: Record<string, unknown>
  // Passed to the spawned CLI only.
  env: Record<string, string>
  // false: the agent loads none of the machine's Claude settings, CLAUDE.md, hooks, plugins
  // or MCP servers, so a Run does the same on any machine. true: it loads them like an
  // interactive session would.
  inheritSettings: boolean
  // Where this agent's plugins come from, loaded for it alone, so a machine with nothing
  // installed (a VM) runs the same skills as a laptop (D118).
  pluginSources: string[]
  // The folders they are in now, handed to the CLI; set by the runner, as a fetch moves them.
  plugins: string[]
  // More MCP servers in Claude Code's own mcpServers shape. Their tools still need
  // allowedTools ("mcp__<name>"), like any other tool.
  mcpServers: Record<string, unknown>
  // The agent's standing instructions, under every rule's prompt (D77).
  appendSystemPrompt?: string
}

// The engine's environment holds the tracker's secrets (.env is loaded into it), and the
// agent must never see them (agent-contract.md). Only what the CLI needs to find itself,
// its login and a shell gets through; anything more goes in options.env.
// SSH_AUTH_SOCK: git over ssh signs in with this machine's ssh-agent (D120).
const PASSED_ENV = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'TMPDIR',
  'LANG',
  'TERM',
  'SSH_AUTH_SOCK',
]

// How the CLI says a --resume id is unknown (claude 2.1.323, exit code 1).
const NO_SESSION = 'No conversation found with session ID'

// How the CLI turns down a --model it does not know (claude 2.1.326): an assistant message of
// model "<synthetic>", then exit code 1, before any work.
const BAD_MODEL = 'issue with the selected model'

// How long doctor waits for the CLI's init line, which comes once MCP servers have connected.
const INIT_TIMEOUT_MS = 60_000

// The variable each way of signing in is read from (code.claude.com/docs/en/authentication).
// Under -p an API key wins over the token, so a token config must carry no key.
const AUTH_ENV: Record<string, string> = {
  'api-key': 'ANTHROPIC_API_KEY',
  'oauth-token': 'CLAUDE_CODE_OAUTH_TOKEN',
}

// The variables of the ways not picked are dropped: the Agents page keeps a secret until it is
// replaced, and under -p an API key wins over the token.
function authEnv(auth: unknown, env: Record<string, string>): Record<string, string> {
  if (auth !== 'inherit-login' && (typeof auth !== 'string' || AUTH_ENV[auth] === undefined))
    throw new Error('options.auth must be inherit-login, api-key or oauth-token')
  const variable = AUTH_ENV[auth]
  if (variable !== undefined && (env[variable] ?? '') === '')
    throw new Error(`options.auth ${auth} needs options.env.${variable}`)
  const unpicked = [...Object.values(AUTH_ENV), 'ANTHROPIC_AUTH_TOKEN'].filter(
    (k) => k !== variable,
  )
  return Object.fromEntries(Object.entries(env).filter(([k]) => !unpicked.includes(k)))
}

function parseOptions(raw: unknown, configDir: string): ClaudeOptions {
  const o = (raw ?? {}) as Record<string, unknown>
  const strings = (key: string): string[] => {
    const v = o[key] ?? []
    if (!Array.isArray(v) || v.some((s) => typeof s !== 'string'))
      throw new Error(`options.${key} must be a list of strings`)
    return v as string[]
  }
  const env = o['env'] ?? {}
  if (
    typeof env !== 'object' ||
    env === null ||
    Object.values(env).some((v) => typeof v !== 'string')
  )
    throw new Error('options.env must map names to strings')
  const badName = Object.keys(env).find((k) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(k))
  if (badName !== undefined)
    throw new Error(`options.env: ${badName} is not a variable name (letters, digits and _)`)
  const permissions = o['permissions'] ?? 'allowlist'
  if (!PERMISSIONS.includes(permissions as Permissions))
    throw new Error(`options.permissions must be ${PERMISSIONS.join(', ')}`)
  const settings = o['settings']
  if (
    settings !== undefined &&
    (typeof settings !== 'object' || settings === null || Array.isArray(settings))
  )
    throw new Error('options.settings must be an object of Claude Code settings')
  // ~ as in a shell; anything else relative is to the config's folder.
  const path = (p: string): string =>
    resolve(configDir, p === '~' || p.startsWith('~/') ? homedir() + p.slice(1) : p)
  const mcpServers = o['mcpServers'] ?? {}
  if (typeof mcpServers !== 'object' || mcpServers === null || Array.isArray(mcpServers))
    throw new Error('options.mcpServers must map names to servers')
  if ('souzu' in mcpServers) throw new Error('options.mcpServers: the name souzu is taken')
  // The CLI puts an unset ${NAME} in as nothing, and the server then fails with no word why.
  for (const [, name, fallback] of JSON.stringify(mcpServers).matchAll(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)(:-[^}]*)?\}/g,
  ))
    if (
      fallback === undefined &&
      name !== undefined &&
      !(name in env) &&
      !(PASSED_ENV.includes(name) && process.env[name] !== undefined)
    )
      throw new Error(`options.mcpServers: \${${name}} is not set: add ${name} under Environment`)
  if (o['appendSystemPrompt'] !== undefined && o['appendSystemPromptFile'] !== undefined)
    throw new Error('options: set appendSystemPrompt or appendSystemPromptFile, not both')
  let appendSystemPrompt: string | undefined
  if (typeof o['appendSystemPrompt'] === 'string') appendSystemPrompt = o['appendSystemPrompt']
  else if (o['appendSystemPrompt'] !== undefined)
    throw new Error('options.appendSystemPrompt must be text')
  if (o['appendSystemPromptFile'] !== undefined) {
    if (typeof o['appendSystemPromptFile'] !== 'string')
      throw new Error('options.appendSystemPromptFile must be a path')
    const file = path(o['appendSystemPromptFile'])
    if (!existsSync(file)) throw new Error(`options.appendSystemPromptFile: ${file} does not exist`)
    appendSystemPrompt = readFileSync(file, 'utf8')
  }
  const model = o['model'] ?? undefined
  if (model !== undefined && model !== null && typeof model !== 'string')
    throw new Error('options.model must be a model name')
  const effort = o['effort'] ?? undefined
  if (effort !== undefined && !EFFORTS.includes(effort as Effort))
    throw new Error(`options.effort must be one of ${EFFORTS.join(', ')}`)
  const inheritSettings = o['inheritSettings'] ?? false
  if (typeof inheritSettings !== 'boolean')
    throw new Error('options.inheritSettings must be true or false')
  return {
    command: typeof o['command'] === 'string' ? o['command'] : 'claude',
    ...(typeof model === 'string' ? { model } : {}),
    ...(effort === undefined ? {} : { effort: effort as Effort }),
    permissions: permissions as Permissions,
    allowedTools: strings('allowedTools'),
    ...(settings === undefined ? {} : { settings: settings as Record<string, unknown> }),
    env: authEnv(o['auth'] ?? 'inherit-login', env as Record<string, string>),
    // The machine's setup goes with the machine's login: under a key or a token it is off.
    inheritSettings: inheritSettings && (o['auth'] ?? 'inherit-login') === 'inherit-login',
    pluginSources: strings('plugins'),
    plugins: [],
    mcpServers: mcpServers as Record<string, unknown>,
    ...(appendSystemPrompt === undefined ? {} : { appendSystemPrompt }),
  }
}

function claudeArgs(
  options: ClaudeOptions,
  spec: RunSpec,
  session: { resume: string } | { id: string },
  model: string | undefined,
): string[] {
  const mcp = {
    mcpServers: {
      ...options.mcpServers,
      souzu: {
        type: 'http',
        url: spec.mcp.url,
        headers: { Authorization: `Bearer ${spec.mcp.token}` },
        // MCP_TOOL_TIMEOUT alone still ends a call that is silent for 1800 seconds; the
        // server's own timeout lifts that, so a person can take longer to answer (D107).
        timeout: Number(TOOL_TIMEOUT_MS),
      },
    },
  }
  return [
    '-p',
    spec.prompt,
    '--output-format',
    'stream-json',
    '--verbose',
    ...PERMISSION_ARGS[options.permissions],
    '--allowedTools',
    ['mcp__souzu', ...options.allowedTools].join(','),
    ...(options.settings === undefined ? [] : ['--settings', JSON.stringify(options.settings)]),
    '--mcp-config',
    JSON.stringify(mcp),
    ...('resume' in session ? ['--resume', session.resume] : ['--session-id', session.id]),
    ...(model === undefined ? [] : ['--model', model]),
    ...((spec.effort ?? options.effort) === undefined
      ? []
      : ['--effort', String(spec.effort ?? options.effort)]),
    // The clones souzu keeps, where the agent's worktrees write (D120).
    ...(spec.repos === undefined ? [] : ['--add-dir', spec.repos]),
    ...loading(options),
    ...(options.appendSystemPrompt === undefined
      ? []
      : ['--append-system-prompt', options.appendSystemPrompt]),
  ]
}

// The assistant's turn (D205, D212): of the built-in tools only web search and fetch, so no
// shell or files on the engine's machine; then MCP, the person's souzu and the agent's own
// servers. A tool outside allowedTools is refused, since nobody is asked mid-turn.
function chatArgs(
  options: ClaudeOptions,
  spec: ChatSpec,
  session: { resume: string } | { id: string },
): string[] {
  const mcp = {
    mcpServers: {
      ...options.mcpServers,
      souzu: {
        type: 'http',
        url: spec.mcp.url,
        headers: { Authorization: `Bearer ${spec.mcp.token}` },
        // A call can wait on the person's confirmation in the chat (D213), as a Run's waits
        // on an approval.
        timeout: Number(TOOL_TIMEOUT_MS),
      },
    },
  }
  const instructions = [options.appendSystemPrompt, spec.instructions]
    .filter((p) => p !== undefined && p !== '')
    .join('\n\n')
  return [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--tools',
    WEB_TOOLS.join(','),
    '--permission-mode',
    'default',
    '--allowedTools',
    ['mcp__souzu', ...WEB_TOOLS, ...options.allowedTools.filter((t) => t.startsWith('mcp__'))].join(
      ',',
    ),
    ...(options.settings === undefined ? [] : ['--settings', JSON.stringify(options.settings)]),
    '--mcp-config',
    JSON.stringify(mcp),
    ...('resume' in session ? ['--resume', session.resume] : ['--session-id', session.id]),
    ...(options.model === undefined ? [] : ['--model', options.model]),
    ...(options.effort === undefined ? [] : ['--effort', options.effort]),
    ...loading(options),
    ...(instructions === '' ? [] : ['--append-system-prompt', instructions]),
    // Typed by a person: one that starts with a dash, as a list does, is not an option.
    '--',
    spec.message,
  ]
}

// Claude's own tools that reach the web: the assistant has them, and a new agent may use them
// without asking (D212).
const WEB_TOOLS = ['WebSearch', 'WebFetch']

// The souzu MCP tool the CLI asks before a call allowedTools does not cover (D107).
const ASK_TOOL = 'mcp__souzu__ask_permission'

// Each way of permitting in claude's own flags (D107). Under allowlist the CLI asks the
// engine, which asks a person; auto has nobody to ask, so its classifier's doubts are denied.
const PERMISSION_ARGS: Record<Permissions, string[]> = {
  allowlist: ['--permission-mode', 'default', '--permission-prompt-tool', ASK_TOOL],
  auto: ['--permission-mode', 'auto', '--permission-prompts', 'none'],
  bypass: ['--permission-mode', 'bypassPermissions'],
}

// How claude words a call it refused with nobody to ask (claude 2.1.323): no person in reach,
// or a PreToolUse hook said no. A call a person denied is not one of these.
const REFUSED = /^(Permission to use .* has been denied|PreToolUse:.* hook error)/

// Refused this often with nobody to ask, the agent is going nowhere: it is ended and the item
// asks a person instead of the agent burning its budget on other ways round (D107).
const REFUSALS_TO_STOP = 3

// The official installer (code.claude.com/docs/en/setup), shown when the CLI is missing; souzu
// never runs it itself (D108).
const INSTALL = 'curl -fsSL https://claude.ai/install.sh | bash'

// What the Agents page asks for (D111).
const FORM: OptionsForm = {
  // May read and edit files, run git and node, and search and read the web; asked before
  // anything else (D110, D212).
  defaults: {
    permissions: 'allowlist',
    auth: 'inherit-login',
    allowedTools: [
      'Read',
      'Edit',
      'Write',
      'Glob',
      'Grep',
      'Bash(git:*)',
      'Bash(node:*)',
      ...WEB_TOOLS,
    ],
  },
  fields: [
    {
      key: 'permissions',
      label: 'Permissions',
      type: 'select',
      required: true,
      choices: [
        { value: 'allowlist', label: 'Default mode: Allowed tools, the rest asked on the board' },
        { value: 'auto', label: 'Auto mode' },
        { value: 'bypass', label: 'Bypass permissions: only in a container' },
      ],
    },
    {
      key: 'allowedTools',
      label: 'Allowed tools',
      type: 'list',
      placeholder: 'Read\nEdit\nBash(git:*)',
      description:
        'One per line, in Claude Code syntax. The souzu tools are always allowed; Allow always on the board adds here.',
    },
    {
      key: 'auth',
      label: 'Sign-in',
      type: 'select',
      required: true,
      choices: [
        { value: 'inherit-login', label: "This machine's claude login" },
        { value: 'api-key', label: 'An Anthropic API key' },
        { value: 'oauth-token', label: 'A token from claude setup-token' },
      ],
    },
    {
      key: 'env.ANTHROPIC_API_KEY',
      label: 'API key',
      type: 'secret',
      showWhen: { key: 'auth', value: 'api-key' },
      placeholder: 'sk-ant-api03-…',
    },
    {
      key: 'env.CLAUDE_CODE_OAUTH_TOKEN',
      label: 'OAuth token',
      type: 'secret',
      showWhen: { key: 'auth', value: 'oauth-token' },
      placeholder: 'sk-ant-oat01-…',
      description: 'Run claude setup-token on a machine you are signed in on, and paste it here.',
    },
    {
      key: 'inheritSettings',
      label: "Use this machine's Claude setup",
      type: 'boolean',
      showWhen: { key: 'auth', value: 'inherit-login' },
      description:
        "Loads this machine's settings, CLAUDE.md, hooks, plugins and MCP servers, as claude in a terminal does. A Run then differs from machine to machine, and those MCP servers are not checked. The agent gets their tools with your sign-in: a tracker's MCP server, such as Atlassian's, lets it move items itself, which the engine cannot stop.",
    },
    {
      key: 'model',
      label: 'Model',
      type: 'select',
      custom: true,
      choices: MODEL_ALIASES.map((m) => ({ value: m, label: m })),
      placeholder: 'the CLI default',
      description:
        'An alias runs the newest model of its kind. Another name, such as claude-opus-5-5, can be typed in.',
    },
    {
      key: 'effort',
      label: 'Effort',
      type: 'select',
      choices: EFFORTS.map((e) => ({ value: e, label: e })),
      placeholder: 'the CLI default',
    },
    {
      key: 'appendSystemPrompt',
      label: 'Base prompt',
      type: 'textarea',
      placeholder: 'Reply in Traditional Chinese.\nRun pnpm check before you finish.',
      description: "This agent's standing instructions, under every rule's prompt.",
    },
    {
      key: 'env',
      label: 'Environment',
      type: 'secrets',
      placeholder: 'GITHUB_TOKEN',
      description:
        'Secrets for the CLI, e.g. tokens for MCP servers: write them there as ${GITHUB_TOKEN}.',
    },
    {
      key: 'plugins',
      label: 'Plugins',
      type: 'list',
      add: 'Add plugin',
      placeholder:
        '~/my-marketplace/plugins/sdd or https://github.com/someone/skills/tree/main/skills/bar',
      description:
        'A plugin (the folder that holds .claude-plugin/) or a single skill (a folder with SKILL.md, then named skills:<folder>), on this machine or a GitHub or GitLab folder. A branch is fetched again hourly; a commit stays. One that does not load holds back every rule on this agent.',
    },
    {
      key: 'mcpServers',
      label: 'MCP servers',
      type: 'json',
      add: 'Add MCP server',
      placeholder:
        '{\n  "type": "http",\n  "url": "https://api.githubcopilot.com/mcp/",\n  "headers": { "Authorization": "Bearer ${GITHUB_TOKEN}" }\n}',
      description:
        "Each in Claude Code's mcpServers shape, tokens as ${NAME} from Environment. One that does not connect holds back every rule on this agent. Their tools still go in Allowed tools.",
    },
    {
      key: 'settings',
      label: 'Settings',
      type: 'json',
      placeholder: '{\n  "permissions": {\n    "deny": ["Bash(rm:*)"]\n  }\n}',
      description: 'Claude Code settings for this agent, e.g. hooks and permissions.deny.',
    },
  ],
  // A shell command is allowed as typed, any other tool whole (Claude Code permission rules).
  allow: ({ tool, input }) => {
    const command = (input as { command?: unknown } | null)?.command
    return {
      key: 'allowedTools',
      entry: tool === 'Bash' && typeof command === 'string' ? `Bash(${command})` : tool,
    }
  },
  // A marketplace pasted under Plugins opens into its plugins, to pick from (D118).
  expand: async (key, value, ctx) => (key === 'plugins' ? marketplaceOf(value, ctx) : undefined),
}

// What decides which skills and MCP servers the agent has, the same for a Run and for doctor.
const loading = (options: ClaudeOptions): string[] => [
  ...options.plugins.flatMap((dir) => ['--plugin-dir', dir]),
  ...(options.inheritSettings ? [] : ['--strict-mcp-config', '--setting-sources', '']),
]

// How long claude waits on an MCP tool: over HTTP it gives up after 60 seconds otherwise,
// and ask_permission waits for a person (claude 2.1.323, D107). Past this the agent is told
// the call timed out, and the contract has it ask on the item. Set both as MCP_TOOL_TIMEOUT
// and as the souzu server's timeout: 2.1.332 cuts a silent call at 1800 seconds without
// the latter.
const TOOL_TIMEOUT_MS = String(24 * 60 * 60 * 1000)

function agentEnv(options: ClaudeOptions): Record<string, string> {
  const env: Record<string, string> = { MCP_TOOL_TIMEOUT: TOOL_TIMEOUT_MS }
  for (const key of PASSED_ENV) {
    const v = process.env[key]
    if (v !== undefined) env[key] = v
  }
  return Object.assign(env, options.env)
}

interface Init {
  mcp_servers?: { name: string; status: string }[]
  skills?: string[]
  plugins?: { path: string }[]
  plugin_errors?: { path?: string; message: string }[]
}

// Starts the CLI the way a Run would, without the souzu server, reads the init line it prints
// before the model is asked anything, and ends it there.
function readInit(options: ClaudeOptions, cwd: string): Promise<Init | string> {
  return new Promise((resolve) => {
    const args = [
      '-p',
      'Reply with ok.',
      '--output-format',
      'stream-json',
      '--verbose',
      ...(Object.keys(options.mcpServers).length === 0
        ? []
        : ['--mcp-config', JSON.stringify({ mcpServers: options.mcpServers })]),
      ...loading(options),
    ]
    const proc = spawn(options.command, args, {
      cwd,
      env: agentEnv(options),
      detached: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    let buffered = ''
    const end = (result: Init | string): void => {
      clearTimeout(timer)
      try {
        if (proc.pid !== undefined) process.kill(-proc.pid, 'SIGKILL')
      } catch {
        // Already gone.
      }
      resolve(result)
    }
    const timer = setTimeout(
      () => end(`printed no init line within ${INIT_TIMEOUT_MS / 1000}s`),
      INIT_TIMEOUT_MS,
    )
    proc.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      buffered += chunk
      const lines = buffered.split('\n')
      buffered = lines.pop() ?? ''
      for (const line of lines) {
        let event: { type?: string; subtype?: string } & Init
        try {
          event = JSON.parse(line) as typeof event
        } catch {
          continue
        }
        if (event.type === 'system' && event.subtype === 'init') return end(event)
      }
    })
    proc.on('error', (e) => end(e.message))
    proc.on('close', (code) => {
      clearTimeout(timer)
      resolve(`exited with ${String(code)} before its init line`)
    })
  })
}

const plugin: Plugin = definePlugin({
  name: '@souzu/claude-cli',
  apiVersion: API_VERSION,
  forms: { runner: FORM },
  // Without a source to fetch the runner is built at once, so options that do not hold
  // throw here; with one, it is built once every source has a commit to run on (D118).
  runner: (ctx, raw) => {
    const options = parseOptions(raw, ctx.configDir)
    const sources = createPluginSet(options.pluginSources, ctx)
    // How each MCP server stood at the last doctor.
    let connections: Record<string, Connection> = {}
    const runner: RunnerPort = {
      plugins: () => sources.fetched(),
      connections: () => connections,
      skills: () => callableSkills(sources.dirs()),
      async updatePlugins(source) {
        const fetched = await sources.update(source)
        options.plugins = sources.dirs()
        return fetched
      },
      async doctor() {
        const findings: DoctorFinding[] = []
        connections = {}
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
        if (options.permissions === 'allowlist' && options.allowedTools.length === 0)
          findings.push({
            level: 'warning',
            message:
              'allowedTools is empty: the agent can call the souzu tools and nothing else, so it cannot change a file',
          })
        // An MCP server given here is there to be used, so one that does not connect stops the
        // start; the machine's own (inheritSettings) are not checked.
        const mcpServers = Object.keys(options.mcpServers)
        for (const f of sources.fetched())
          if (f.error !== undefined)
            findings.push({
              level: 'warning',
              message: `plugins: ${f.source} could not be fetched (${f.error}); running on ${f.commit?.slice(0, 7) ?? 'nothing'}`,
            })
        if (mcpServers.length === 0 && options.plugins.length === 0) return findings
        const init = await readInit(options, ctx.configDir)
        if (typeof init === 'string')
          return [...findings, { level: 'error', message: `${options.command} ${init}` }]
        // Same for a plugin folder: a folder with no plugin in it the CLI passes over in silence.
        for (const dir of options.plugins)
          if (!(init.plugins ?? []).some((p) => p.path === dir))
            findings.push({
              level: 'error',
              message: `plugins: ${sources.sourceOf(dir)} did not load: ${
                init.plugin_errors?.find((e) => e.path === dir)?.message ??
                'no Claude Code plugin there (.claude-plugin/plugin.json)'
              }`,
            })
        const checked: Record<string, Connection> = {}
        for (const name of mcpServers) {
          const status = init.mcp_servers?.find((m) => m.name === name)?.status ?? 'missing'
          // claude mcp login only knows a server added to the CLI's own config, and keeps the
          // sign-in under the config folder this agent runs with (claude 2.1.330).
          const server = options.mcpServers[name] as { type?: unknown; url?: unknown }
          const dir = options.env['CLAUDE_CONFIG_DIR']
          const cli = dir === undefined ? 'claude' : `CLAUDE_CONFIG_DIR=${dir} claude`
          const fix =
            status === 'needs-auth' && typeof server.url === 'string'
              ? `${cli} mcp add --transport ${typeof server.type === 'string' ? server.type : 'http'} ${name} ${server.url} && ${cli} mcp login ${name}`
              : undefined
          checked[name] = { status, ...(fix === undefined ? {} : { fix }) }
          if (status === 'needs-auth')
            findings.push({
              level: 'error',
              message: `mcpServers: ${name} needs a sign-in: give it a token in its headers or env from Environment, or sign in once on this machine`,
              ...(fix === undefined ? {} : { fix }),
            })
          else if (status !== 'connected')
            findings.push({ level: 'error', message: `mcpServers: ${name} is ${status}` })
        }
        connections = checked
        for (const name of sources.skills())
          if (!(init.skills ?? []).includes(name))
            // The CLI passes over a SKILL.md without a description in silence (claude 2.1.330).
            findings.push({
              level: 'error',
              message: `plugins: ${name} did not load: its SKILL.md has to start with a name and a description`,
            })
        return findings
      },

      start(spec) {
        sources.refreshIfStale()
        options.plugins = sources.dirs()
        const log = createWriteStream(spec.logPath, { flags: 'a' })
        const env = Object.assign(agentEnv(options), {
          SOUZU_RUN_ID: spec.runId,
          SOUZU_TARGET: spec.target,
          SOUZU_WORKSPACE: spec.workspace,
          ...(spec.repos === undefined ? {} : { SOUZU_REPOS: spec.repos }),
        })
        // Until its output closes: the CLI can exit before what it started, which is still to end.
        let child: ChildProcess | undefined
        let stopped = false
        // Read off the stream as it goes (D107).
        const toolNames = new Map<string, string>()
        const refused: string[] = []
        let stoppedFor: string | undefined
        let denials: Denial[] | undefined
        let buffered = ''
        let badModel = false
        const read = (line: string): void => {
          let event: {
            type?: string
            message?: {
              model?: string
              content?: {
                type?: string
                id?: string
                name?: string
                tool_use_id?: string
                is_error?: boolean
                content?: unknown
              }[]
            }
            permission_denials?: { tool_name?: unknown; tool_input?: unknown }[]
          }
          try {
            event = JSON.parse(line) as typeof event
          } catch {
            return
          }
          // The CLI's own message only: the work may read the same words, e.g. in an old comment.
          if (event.message?.model === '<synthetic>' && line.includes(BAD_MODEL)) badModel = true
          if (event.type === 'result' && Array.isArray(event.permission_denials))
            denials = event.permission_denials.map((d) => ({
              tool: String(d.tool_name),
              input: d.tool_input,
            }))
          for (const part of event.message?.content ?? []) {
            if (part.type === 'tool_use' && part.id !== undefined)
              toolNames.set(part.id, part.name ?? '')
            const text =
              typeof part.content === 'string'
                ? part.content
                : Array.isArray(part.content)
                  ? ((part.content[0] as { text?: unknown } | undefined)?.text ?? '')
                  : ''
            if (typeof text !== 'string') continue
            if (part.type !== 'tool_result' || part.is_error !== true || !REFUSED.test(text))
              continue
            refused.push(toolNames.get(part.tool_use_id ?? '') ?? 'a tool')
            if (refused.length === REFUSALS_TO_STOP && stoppedFor === undefined) {
              stoppedFor = `its CLI refused it ${REFUSALS_TO_STOP} times with nobody to ask (${refused.join(', ')}); allow what it needs on the Agents page, or answer how to do without`
              handle.terminate('SIGTERM')
            }
          }
        }

        const once = (session: { resume: string } | { id: string }, model: string | undefined) =>
          new Promise<{ exit: RunExit; stderr: string }>((resolve) => {
            spec.onSession('resume' in session ? session.resume : session.id)
            let stderr = ''
            // A line the last process left half-written is not the start of this one's.
            buffered = ''
            // Its own process group, so terminate reaches whatever the CLI started too.
            const proc = spawn(options.command, claudeArgs(options, spec, session, model), {
              cwd: spec.workspace,
              env,
              detached: true,
              stdio: ['ignore', 'pipe', 'pipe'],
            })
            child = proc
            if (proc.pid !== undefined) spec.onSpawn(proc.pid)
            proc.stdout.setEncoding('utf8').on('data', (chunk: string) => {
              log.write(chunk)
              spec.onActivity()
              buffered += chunk
              const lines = buffered.split('\n')
              buffered = lines.pop() ?? ''
              for (const line of lines) read(line)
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

        // The rule's, over the agent's own (D195).
        const model = spec.model ?? options.model
        const exit = (async (): Promise<RunExit> => {
          let resume = spec.resume
          let result = await once(resume === undefined ? { id: randomUUID() } : { resume }, model)
          // The session is gone (cleared, another machine): start over rather than fail,
          // since the tracker holds what the agent needs (data-model.md).
          if (!stopped && resume !== undefined && result.stderr.includes(NO_SESSION)) {
            resume = undefined
            result = await once({ id: randomUUID() }, model)
          }
          // A model name the CLI does not know runs on its default instead of failing the Run:
          // the names are the CLI's to keep, not souzu's. The log says so.
          let notes: string[] | undefined
          if (!stopped && badModel && model !== undefined) {
            log.write(`model ${model} was not accepted; running on the CLI default\n`)
            notes = [
              `the model "${model}" is not one the CLI knows, so this ran on its default model. Fix the name ${spec.model === undefined ? 'on the Agents page' : "in the rule's Model on the Workflow page"}.`,
            ]
            // Not the gone session again, when the first try found it gone.
            result = await once(resume === undefined ? { id: randomUUID() } : { resume }, undefined)
          }
          await new Promise((resolve) => log.end(resolve))
          return {
            ...result.exit,
            ...(denials === undefined || denials.length === 0 ? {} : { denials }),
            ...(stoppedFor === undefined ? {} : { stoppedFor }),
            ...(notes === undefined ? {} : { notes }),
          }
        })()

        const handle: RunHandle = {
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
        return handle
      },
    }
    runner.chat = (spec: ChatSpec): ChatHandle => {
      sources.refreshIfStale()
      options.plugins = sources.dirs()
      let child: ChildProcess | undefined
      let stopped = false
      let failed: string | undefined
      const read = (line: string): void => {
        let event: {
          type?: string
          subtype?: string
          session_id?: string
          is_error?: boolean
          result?: unknown
          message?: { content?: { type?: string; text?: string; name?: string }[] }
        }
        try {
          event = JSON.parse(line) as typeof event
        } catch {
          return
        }
        if (event.type === 'system' && event.subtype === 'init' && event.session_id !== undefined)
          spec.onEvent({ type: 'session', id: event.session_id })
        if (event.type === 'assistant')
          for (const part of event.message?.content ?? []) {
            if (part.type === 'text' && part.text !== undefined && part.text !== '')
              spec.onEvent({ type: 'text', text: part.text })
            if (part.type === 'tool_use' && part.name !== undefined)
              spec.onEvent({ type: 'tool', name: part.name })
          }
        if (event.type === 'result' && event.is_error === true)
          failed = typeof event.result === 'string' ? event.result : (event.subtype ?? 'failed')
      }
      const once = (session: { resume: string } | { id: string }) =>
        new Promise<{ code: number | null; stderr: string }>((resolve) => {
          let stderr = ''
          let buffered = ''
          const proc = spawn(options.command, chatArgs(options, spec, session), {
            cwd: spec.cwd,
            env: agentEnv(options),
            detached: true,
            stdio: ['ignore', 'pipe', 'pipe'],
          })
          child = proc
          proc.stdout.setEncoding('utf8').on('data', (chunk: string) => {
            buffered += chunk
            const lines = buffered.split('\n')
            buffered = lines.pop() ?? ''
            for (const line of lines) read(line)
          })
          proc.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
          proc.on('error', (e) =>
            resolve({ code: null, stderr: `could not start ${options.command}: ${e.message}` }),
          )
          proc.on('close', (code) => {
            child = undefined
            resolve({ code, stderr })
          })
        })
      const done = (async (): Promise<{ error?: string }> => {
        let result = await once(
          spec.resume === undefined ? { id: randomUUID() } : { resume: spec.resume },
        )
        // The conversation is gone (cleared, another machine): a new one rather than an error.
        if (!stopped && spec.resume !== undefined && result.stderr.includes(NO_SESSION)) {
          failed = undefined
          result = await once({ id: randomUUID() })
        }
        if (stopped) return {}
        if (failed !== undefined) return { error: failed }
        if (result.code !== 0)
          return {
            error: result.stderr.trim() || `${options.command} exited with ${String(result.code)}`,
          }
        return {}
      })()
      return {
        done,
        stop() {
          stopped = true
          if (child?.pid === undefined) return
          try {
            process.kill(-child.pid, 'SIGTERM')
          } catch {
            // Already gone.
          }
        },
      }
    }
    options.plugins = sources.dirs()
    if (!sources.git) return runner
    // Every source fetched before: built on that at once, the fetch goes on behind it (D118).
    if (sources.fetched().every((f) => f.commit !== undefined)) {
      void sources.update().then(() => (options.plugins = sources.dirs()))
      return runner
    }
    return sources.update().then((fetched) => {
      const none = fetched.find((f) => f.commit === undefined)
      if (none !== undefined)
        throw new Error(`options.plugins: ${none.source} could not be fetched: ${none.error ?? ''}`)
      options.plugins = sources.dirs()
      return runner
    })
  },
})

export default plugin
