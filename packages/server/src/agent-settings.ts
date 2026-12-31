import {
  assertEditsFlow,
  assertEditsInstance,
  InvalidInput,
  saveInstance,
  NotFound,
  type Account,
  type AgentSkill,
  type Connection,
  type FetchedPlugin,
  type OptionChoice,
  type OptionField,
  type OptionsForm,
  type PluginContext,
  type RowChoice,
  type RunnerPort,
  type StorePort,
} from '@souzu/core'
import { agentChecks, type Finding } from './doctor'
import type { LiveFlow } from './flow'
import {
  checkRequired,
  getPath,
  isObject,
  keepSecrets,
  mapSecrets,
  secretKeys,
  setPath,
  withoutSecrets,
  type Raw,
} from './options-form'
import { loadRunner, loadRunnerForm } from './plugin-loader'
import type { Secrets } from './secrets'

// One agent: a runner plugin and its options, picked by name from a rule. Kept in the store
// and edited by an admin on the Agents page (D105, D107). Secrets are in the clear here; only
// the store sees them sealed.
export interface AgentSettings {
  plugin: string
  options: Raw
}

export type AgentsSettings = Record<string, AgentSettings>

// What a store never saved to runs on (D110): both CLIs with this machine's login, each on
// its plugin's own defaults.
export const DEFAULT_AGENTS: Readonly<Record<string, string>> = {
  claude: '@souzu/claude-cli',
  codex: '@souzu/codex-cli',
}

// A rule names its agent by this, so it never changes once made.
const NAME = /^[a-z0-9][a-z0-9-]*$/

export interface AgentView {
  name: string
  plugin: string
  options: Raw
  secretsSet: string[]
  fields: OptionField[]
  // The plugins its runner fetched, and the commit each is on (D118).
  fetched?: FetchedPlugin[]
}

// What a rule may set over its agent's own: the runner form's field of that key (D195).
export const RULE_OVERRIDES = ['model', 'effort'] as const

export interface RuleOverride {
  // The agent's own value; left out, the CLI's default.
  value?: string
  choices: OptionChoice[]
  // Anything typed is taken, as the field's own custom.
  custom: boolean
}

export interface LiveAgents {
  // Read at each Run's start, so a save applies from the next Run; one going keeps its own.
  runners(): Readonly<Record<string, RunnerPort>>
  current(): AgentsSettings
  view(): Promise<{ version?: number; agents: AgentView[] }>
  // The form of any runner plugin, for adding an agent on it.
  form(plugin: string): Promise<{ fields: OptionField[]; defaults: Record<string, unknown> }>
  // Each agent's own preflight: the CLI is there, signed in, has what it needs (D108).
  check(): Promise<Finding[]>
  // The agents the last check found an error in: their rules start nothing until a check
  // passes again (D119). Checked at start, on the Agents page, and after each change: the
  // page's save waits for it, the others run it behind.
  blocked(): ReadonlySet<string>
  // Each agent's MCP servers as the last check found them (D119).
  connections(): Record<string, Record<string, Connection>>
  // The skills each agent can call on its own, for the Workflow page to complete (D126).
  skills(): Record<string, AgentSkill[]>
  // The choices of a runner's select fields, looked up from what is filled in so far, for the
  // Agents page; like the tracker's (D139).
  choices(actor: Account, plugin: string, options: unknown): Promise<Record<string, OptionChoice[]>>
  // What a rule on this agent may set over its own, with the choices for each once the rule's
  // model is in: a runner without such a field has none of it (D195).
  overrides(
    actor: Account,
    name: string,
    model?: string,
  ): Promise<Partial<Record<(typeof RULE_OVERRIDES)[number], RuleOverride>>>
  save(actor: Account, expected: number | undefined, raw: unknown): Promise<number>
  // Adds a call a person allowed for good to the agent's own list (D107).
  allow(actor: Account, name: string, call: { tool: string; input: unknown }): Promise<void>
  // What a row of a runner's list opens into, e.g. a claude marketplace's plugins (D118).
  expand(
    actor: Account,
    plugin: string,
    key: string,
    value: string,
  ): Promise<RowChoice[] | undefined>
  // Fetches the agent's plugins again now, for the next Run (D118).
  updatePlugins(actor: Account, name: string, source?: string): Promise<FetchedPlugin[]>
}

// A check of every agent, with each one's MCP servers as it found them: what the Agents page
// shows after a check or a save. An admin's, checked here for every way in.
export async function checkAgents(
  agents: LiveAgents,
  actor: Account,
): Promise<{
  findings: Finding[]
  connections: Record<string, Record<string, Connection>>
}> {
  assertEditsInstance(actor)
  const findings = await agents.check()
  return { findings, connections: agents.connections() }
}

export interface AgentsDeps {
  store: StorePort
  // Every board's flow: a rule on any of them may name an agent (D155).
  flows: () => readonly LiveFlow[]
  secrets: Secrets
  ctx: PluginContext
}

async function formOf(plugin: string, configDir: string): Promise<OptionsForm | undefined> {
  try {
    return await loadRunnerForm(plugin, configDir)
  } catch (e) {
    throw new InvalidInput(e instanceof Error ? e.message : String(e))
  }
}

// The agents as last saved, their secrets opened, or the defaults.
export async function readAgentSettings(
  store: StorePort,
  secrets: Secrets,
  configDir: string,
): Promise<{ settings: AgentsSettings; version?: number }> {
  const latest = await store.latestSettings('agents')
  if (latest === undefined) {
    const settings: AgentsSettings = {}
    for (const [name, plugin] of Object.entries(DEFAULT_AGENTS))
      settings[name] = {
        plugin,
        options: (await loadRunnerForm(plugin, configDir))?.defaults ?? {},
      }
    return { settings }
  }
  const saved = latest.value as AgentsSettings
  const settings: AgentsSettings = {}
  for (const [name, agent] of Object.entries(saved)) {
    const form = await loadRunnerForm(agent.plugin, configDir)
    settings[name] = {
      plugin: agent.plugin,
      options: mapSecrets(agent.options, secretKeys(form, agent.options), (v) => secrets.open(v)),
    }
  }
  return { settings, version: latest.version }
}

// Throws InvalidInput with the plugin's own words on options it turns down.
export async function buildRunners(
  settings: AgentsSettings,
  ctx: PluginContext,
): Promise<Record<string, RunnerPort>> {
  const runners: Record<string, RunnerPort> = {}
  for (const [name, agent] of Object.entries(settings)) {
    try {
      runners[name] = await loadRunner(agent.plugin, agent.options, ctx.configDir, ctx)
    } catch (e) {
      // Options the plugin turned down: its own words are the whole story for the page that
      // edits them; a plugin that did not load keeps its name in front.
      const own =
        e instanceof Error && e.message.includes(': create runner: ') && e.cause instanceof Error
          ? e.cause.message
          : undefined
      throw new InvalidInput(
        `agent ${name}: ${own ?? (e instanceof Error ? e.message : String(e))}`,
      )
    }
  }
  return runners
}

export async function createLiveAgents(
  deps: AgentsDeps,
  initial: { settings: AgentsSettings; version?: number },
): Promise<LiveAgents> {
  const { store, flows, secrets, ctx } = deps
  let settings = initial.settings
  let version = initial.version
  let runners = await buildRunners(settings, ctx)
  let blocked: ReadonlySet<string> = new Set()
  const live: LiveAgents = {
    runners: () => runners,
    current: () => settings,
    async view() {
      const agents: AgentView[] = []
      for (const [name, agent] of Object.entries(settings)) {
        const form = await loadRunnerForm(agent.plugin, ctx.configDir)
        const secret = secretKeys(form, agent.options)
        agents.push({
          name,
          plugin: agent.plugin,
          options: withoutSecrets(agent.options, secret),
          secretsSet: secret.filter((k) => getPath(agent.options, k) !== undefined),
          fields: form?.fields ?? [],
          ...(runners[name]?.plugins === undefined ? {} : { fetched: runners[name].plugins() }),
        })
      }
      return { ...(version === undefined ? {} : { version }), agents }
    },
    async form(plugin) {
      const form = await formOf(plugin, ctx.configDir)
      return { fields: form?.fields ?? [], defaults: form?.defaults ?? {} }
    },
    async check() {
      const checked = runners
      const findings = await agentChecks(checked)
      // A save while it ran is checked on its own.
      if (checked === runners)
        blocked = new Set(
          findings.filter((f) => f.level === 'error').map((f) => f.where.replace(/^agent /, '')),
        )
      return findings
    },
    blocked: () => blocked,
    connections: () =>
      Object.fromEntries(
        Object.entries(runners).map(([name, runner]) => [name, runner.connections?.() ?? {}]),
      ),
    async choices(actor, plugin, options) {
      assertEditsInstance(actor)
      const form = await formOf(plugin, ctx.configDir)
      if (form?.choices === undefined) return {}
      try {
        return await form.choices(isObject(options) ? options : {})
      } catch (e) {
        throw new InvalidInput(e instanceof Error ? e.message : String(e))
      }
    },
    async overrides(actor, name, model) {
      assertEditsFlow(actor)
      const agent = settings[name]
      if (agent === undefined) throw new NotFound(`no agent ${name}`)
      const form = await formOf(agent.plugin, ctx.configDir)
      const looked =
        form?.choices === undefined
          ? {}
          : await form
              .choices(model === undefined ? agent.options : { ...agent.options, model })
              // A lookup that fails leaves the field's own list.
              .catch(() => ({}) as Record<string, OptionChoice[]>)
      const out: Partial<Record<(typeof RULE_OVERRIDES)[number], RuleOverride>> = {}
      for (const key of RULE_OVERRIDES) {
        const field = form?.fields.find((f) => f.key === key)
        if (field === undefined) continue
        const own = getPath(agent.options, key)
        out[key] = {
          ...(typeof own === 'string' && own !== '' ? { value: own } : {}),
          choices: looked[key] ?? field.choices ?? [],
          custom: field.type !== 'select' || field.custom === true,
        }
      }
      return out
    },
    skills: () =>
      Object.fromEntries(
        Object.entries(runners).map(([name, runner]) => [name, runner.skills?.() ?? []]),
      ),
    async save(actor, expected, raw) {
      assertEditsInstance(actor)
      if (!isObject(raw)) throw new InvalidInput('agents must map names to agents')
      const next: AgentsSettings = {}
      const sealed: AgentsSettings = {}
      for (const [name, agent] of Object.entries(raw)) {
        if (!NAME.test(name))
          throw new InvalidInput(
            `agent name ${name}: lowercase letters, digits and dashes, starting with a letter or digit`,
          )
        if (!isObject(agent) || typeof agent['plugin'] !== 'string' || agent['plugin'] === '')
          throw new InvalidInput(`agent ${name}: plugin must be a package name or a folder`)
        const plugin = agent['plugin']
        const options = agent['options'] ?? {}
        if (!isObject(options)) throw new InvalidInput(`agent ${name}: options must be an object`)
        const copyOf = agent['copyOf']
        if (copyOf !== undefined && typeof copyOf !== 'string')
          throw new InvalidInput(`agent ${name}: copyOf must be an agent's name`)
        if (copyOf !== undefined && settings[copyOf] === undefined)
          throw new InvalidInput(`agent ${name}: copies ${copyOf}, which is not saved`)
        const form = await formOf(plugin, ctx.configDir)
        // A duplicate made on the page carries no secrets, which are never sent to it: blank
        // ones come from the agent it copies until it is saved under its own name (D189).
        const before = settings[name] ?? (copyOf === undefined ? undefined : settings[copyOf])
        // A name taken off a secrets field goes with its value: only the names sent are kept.
        const filled = keepSecrets(
          options,
          secretKeys(form, options),
          before?.plugin === plugin ? before.options : undefined,
        )
        const secret = secretKeys(form, filled)
        const missing = checkRequired(filled, form)
        if (missing !== undefined) throw new InvalidInput(`agent ${name}: ${missing}`)
        next[name] = { plugin, options: filled }
        sealed[name] = { plugin, options: mapSecrets(filled, secret, (v) => secrets.seal(v)) }
      }
      const names = Object.keys(next)
      // A flow never saved has the default rules, which move to the first agent (D114).
      const orphaned = flows().flatMap((flow) =>
        flow.saved().version === undefined
          ? []
          : flow.current().rules.filter((r) => !names.includes(r.agent)),
      )
      if (orphaned.length > 0)
        throw new InvalidInput(
          `rules still use these agents; point them elsewhere on the Workflow page first: ${orphaned
            .map((r) => `${r.id} (${r.agent})`)
            .join(', ')}`,
        )
      const built = await buildRunners(next, ctx)
      const saved = await saveInstance(store, 'agents', actor, expected, sealed)
      runners = built
      settings = next
      version = saved.version
      for (const flow of flows()) flow.rebase({ ...flow.context, agents: names })
      return saved.version
    },
    async expand(actor, plugin, key, value) {
      assertEditsInstance(actor)
      const form = await formOf(plugin, ctx.configDir)
      if (form?.expand === undefined) return undefined
      try {
        return await form.expand(key, value, ctx)
      } catch (e) {
        throw new InvalidInput(e instanceof Error ? e.message : String(e))
      }
    },
    async updatePlugins(actor, name, source) {
      assertEditsInstance(actor)
      const runner = runners[name]
      if (runner === undefined) throw new NotFound(`no agent ${name}`)
      const fetched = (await runner.updatePlugins?.(source)) ?? []
      void live.check().catch(() => {})
      return fetched
    },
    async allow(actor, name, call) {
      assertEditsInstance(actor)
      const agent = settings[name]
      if (agent === undefined) throw new NotFound(`no agent ${name}`)
      const form = await formOf(agent.plugin, ctx.configDir)
      if (form?.allow === undefined)
        throw new InvalidInput(`agent ${name} has no list to add it to: allow it once instead`)
      const { key, entry } = form.allow(call)
      const list = getPath(agent.options, key)
      const entries = Array.isArray(list) ? (list as unknown[]) : []
      if (entries.includes(entry)) return
      await live.save(actor, version, {
        ...settings,
        [name]: { plugin: agent.plugin, options: setPath(agent.options, key, [...entries, entry]) },
      })
      void live.check().catch(() => {})
    },
  }
  return live
}
