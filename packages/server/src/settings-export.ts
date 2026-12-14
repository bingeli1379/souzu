import {
  boardProblems,
  InvalidInput,
  MAIN_BOARD,
  scopedStore,
  strandedUnits,
  type Account,
  type Board,
  type OptionsForm,
  type StorePort,
} from '@souzu/core'
import { readAgentSettings, type AgentsSettings } from './agent-settings'
import { readBoards, type LiveBoards } from './boards'
import { configFileIn, souzuHome } from './config'
import { defaultFlow, parseFlow } from './flow'
import { parseInstance, pollDefaultFor } from './instance'
import {
  checkRequired,
  getPath,
  isObject,
  mapSecrets,
  sameOptions,
  secretKeys,
  setPath,
  withoutSecrets,
  type Raw,
} from './options-form'
import { officialPluginSpec } from './plugin-catalog'
import { loadRunnerForm, loadTrackerForm, pluginInstalled } from './plugin-loader'
import { parseRepos, readRepoSettings, type ReposSettings } from './repos'
import type { Secrets } from './secrets'
import { readTrackerSettings, type TrackerSettings } from './tracker-settings'

// The settings export (D167): one JSON file with the settings of a whole instance, its
// secrets left blank, for handing them to someone else or carrying them to another store.
// Accounts, sessions, tokens, cards and the startup settings never go in it.

const VERSION = 1

interface PluginSettings {
  plugin: string
  options: Raw
}

export interface SettingsExport {
  souzu: 'settings'
  version: typeof VERSION
  // Every plugin the agents and trackers in it run on, for the other side to install first.
  plugins: string[]
  // As the General page saved it; left out when it never was.
  instance?: unknown
  agents: Record<string, PluginSettings>
  // A key's name with its private key blank; a ${VAR} there is read at import.
  repos: { keys: Record<string, string>; repos: ReposSettings['repos'] }
  boards: { id: string; name: string; flow: unknown; tracker: PluginSettings }[]
}

// What an import can take, one of each in the file: the instance's own documents, the board
// list, and each board's flow and tracker as the store names them.
type Pick = string

export interface ImportSecret {
  // What the import is sent back under: `<pick>:<where>`.
  id: string
  pick: Pick
  label: string
  required: boolean
  // This instance has one to keep: the same agent, board or key on the same plugin.
  kept: boolean
}

export interface ImportPreview {
  // Nothing saved here yet beyond the default flow init writes: what the first page offers.
  fresh: boolean
  parts: { pick: Pick; label: string }[]
  // Plugins the file needs that this instance does not have, with the command adding each.
  missing: { plugin: string; install: string }[]
  secrets: ImportSecret[]
}

export interface ImportDeps {
  // The whole store, accounts and every board's share.
  store: StorePort
  secrets: Secrets
  configDir: string
  // The store's plugin, whose tracker a board that never saved one runs on (D131).
  storePlugin: string
  // Opens a tracker as the board would and answers what keeps it from running there: it does
  // not load, cannot be reached, or another engine already works it (D66).
  probeTracker(board: string, settings: TrackerSettings): Promise<string | undefined>
  // The boards running now, whose cards an import must not strand; none at start.
  boards?: LiveBoards
}

const fail = (message: string): never => {
  throw new InvalidInput(message)
}

const formOf = (role: 'runner' | 'tracker', plugin: string, configDir: string) =>
  (role === 'runner' ? loadRunnerForm : loadTrackerForm)(plugin, configDir)

// Every secret in the options as an empty string: the names under a secrets field stay, so
// the other side knows which ones to fill.
function blanked(options: Raw, form: OptionsForm | undefined): Raw {
  let out = options
  for (const key of secretKeys(form, options))
    if (getPath(options, key) !== undefined) out = setPath(out, key, '')
  return out
}

// What the flow of a board that never saved one runs on: the default rules on the first agent.
async function flowOf(store: StorePort, agents: AgentsSettings): Promise<unknown> {
  return (await store.latestSettings('flow'))?.value ?? defaultFlow(Object.keys(agents)[0])
}

export async function exportSettings(deps: {
  store: StorePort
  secrets: Secrets
  configDir: string
  storePlugin: string
}): Promise<SettingsExport> {
  const { store, secrets, configDir } = deps
  const agents = (await readAgentSettings(store, secrets, configDir)).settings
  const repos = (await readRepoSettings(store, secrets)).settings
  const boards: SettingsExport['boards'] = []
  for (const b of (await readBoards(store)).boards) {
    const scoped = scopedStore(store, b.id)
    const tracker = (await readTrackerSettings(scoped, secrets, configDir, deps.storePlugin))
      .settings
    const form = await formOf('tracker', tracker.plugin, configDir)
    boards.push({
      id: b.id,
      name: b.name,
      flow: await flowOf(scoped, agents),
      tracker: { plugin: tracker.plugin, options: blanked(tracker.options, form) },
    })
  }
  const exported: SettingsExport['agents'] = {}
  for (const [name, agent] of Object.entries(agents))
    exported[name] = {
      plugin: agent.plugin,
      options: blanked(agent.options, await formOf('runner', agent.plugin, configDir)),
    }
  const instance = (await store.latestSettings('instance'))?.value
  return {
    souzu: 'settings',
    version: VERSION,
    plugins: [
      ...new Set([
        ...Object.values(exported).map((a) => a.plugin),
        ...boards.map((b) => b.tracker.plugin),
      ]),
    ],
    ...(instance === undefined ? {} : { instance }),
    agents: exported,
    repos: {
      keys: Object.fromEntries(Object.keys(repos.keys).map((name) => [name, ''])),
      repos: repos.repos,
    },
    boards,
  }
}

const isPluginSettings = (v: unknown): v is PluginSettings =>
  isObject(v) && typeof v['plugin'] === 'string' && v['plugin'] !== '' && isObject(v['options'])

// The file as given, checked for its shape only; what each part says is checked on import.
export function parseExport(raw: unknown): SettingsExport {
  if (!isObject(raw) || raw['souzu'] !== 'settings')
    return fail('not a souzu settings export: it has no "souzu": "settings"')
  if (raw['version'] !== VERSION)
    return fail(`settings export version ${String(raw['version'])}: this souzu reads ${VERSION}`)
  const agents = raw['agents']
  if (!isObject(agents) || !Object.values(agents).every(isPluginSettings))
    return fail('agents must map names to { plugin, options }')
  const repos = raw['repos']
  if (!isObject(repos) || !isObject(repos['keys']) || !isObject(repos['repos']))
    return fail('repos must be { keys, repos }')
  if (!Object.values(repos['keys']).every((k) => typeof k === 'string'))
    return fail('repos.keys must map names to a private key, blank or ${VAR}')
  const boards = raw['boards']
  if (
    !Array.isArray(boards) ||
    !boards.every(
      (b) =>
        isObject(b) &&
        typeof b['id'] === 'string' &&
        typeof b['name'] === 'string' &&
        isPluginSettings(b['tracker']),
    )
  )
    return fail('boards must list { id, name, flow, tracker }')
  return raw as unknown as SettingsExport
}

const BOARD_PARTS = ['flow', 'tracker'] as const

function partsOf(file: SettingsExport): ImportPreview['parts'] {
  return [
    ...(file.instance === undefined ? [] : [{ pick: 'instance', label: 'General' }]),
    { pick: 'agents', label: `Agents: ${Object.keys(file.agents).join(', ') || 'none'}` },
    {
      pick: 'repos',
      label: `Repositories: ${Object.keys(file.repos.repos).join(', ') || 'none'}`,
    },
    { pick: 'boards', label: `Boards: ${file.boards.map((b) => b.name).join(', ')}` },
    ...file.boards.flatMap((b) => [
      { pick: `flow@${b.id}`, label: `${b.name}: workflow` },
      { pick: `tracker@${b.id}`, label: `${b.name}: tracker (${b.tracker.plugin})` },
    ]),
  ]
}

const VAR = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g

// A secret written as ${VAR} is read from the environment at import, for a container that
// keeps its tokens there (D167).
function expanded(value: string, where: string): string {
  return value.replace(VAR, (_, name: string) => {
    const v = process.env[name]
    if (v === undefined) fail(`${where}: ${name} is not set in the environment`)
    return v as string
  })
}

// Whether the store holds nothing a person saved: no settings document, and at most the
// default flow that init or a store switch writes onto the main board (D114, D131).
export async function isFresh(store: StorePort): Promise<boolean> {
  for (const doc of ['instance', 'agents', 'repos', 'boards'] as const)
    if ((await store.latestSettings(doc)) !== undefined) return false
  const main = scopedStore(store, MAIN_BOARD.id)
  if ((await main.latestSettings('tracker')) !== undefined) return false
  const flows = await main.settingsHistory('flow')
  if (flows.length === 0) return true
  if (flows.length > 1) return false
  const rules = (flows[0]?.value as { rules?: { agent?: unknown }[] } | undefined)?.rules
  const agent = rules?.[0]?.agent
  return sameOptions(flows[0]?.value, defaultFlow(typeof agent === 'string' ? agent : undefined))
}

// One plugin's options with their secrets filled from, in order: what the person typed now,
// the file (a ${VAR} read from the environment), and what this instance has on the same plugin.
// Secrets still blank are left out.
function filled(
  options: Raw,
  form: OptionsForm | undefined,
  given: (key: string) => string | undefined,
  before: PluginSettings | undefined,
  plugin: string,
  where: string,
): Raw {
  let out = options
  for (const key of secretKeys(form, options)) {
    const typed = given(key)
    const inFile = getPath(options, key)
    const kept = before?.plugin === plugin ? getPath(before.options, key) : undefined
    const value =
      typed !== undefined && typed !== ''
        ? typed
        : typeof inFile === 'string' && inFile !== ''
          ? expanded(inFile, `${where} ${key}`)
          : kept
    out = setPath(out, key, value === '' ? undefined : value)
  }
  return out
}

function secretsOf(
  pick: Pick,
  prefix: string,
  label: string,
  options: Raw,
  form: OptionsForm | undefined,
  before: PluginSettings | undefined,
  plugin: string,
): ImportSecret[] {
  return secretKeys(form, options).flatMap((key) => {
    const inFile = getPath(options, key)
    // One the file fills itself is not asked for.
    if (typeof inFile === 'string' && inFile !== '') return []
    const field = form?.fields.find((f) => f.key === key)
    const when = field?.showWhen
    // A field the options do not show, e.g. the key of a login not picked, is not asked for.
    if (when !== undefined && getPath(options, when.key) !== when.value) return []
    return [
      {
        id: `${pick}:${prefix}${key}`,
        pick,
        label: `${label}: ${field?.label ?? key}`,
        required: field?.required === true,
        kept: before?.plugin === plugin && getPath(before.options, key) !== undefined,
      },
    ]
  })
}

// What this instance has now, read from the store, secrets opened.
async function current(deps: ImportDeps) {
  const { store, secrets, configDir, storePlugin } = deps
  const agents = await readAgentSettings(store, secrets, configDir)
  const repos = await readRepoSettings(store, secrets)
  const boards = await readBoards(store)
  const perBoard = new Map<
    string,
    { tracker: { settings: TrackerSettings; version?: number }; flow?: number }
  >()
  for (const b of boards.boards) {
    const scoped = scopedStore(store, b.id)
    perBoard.set(b.id, {
      tracker: await readTrackerSettings(scoped, secrets, configDir, storePlugin),
      ...(await scoped
        .latestSettings('flow')
        .then((f) => (f === undefined ? {} : { flow: f.version }))),
    })
  }
  return { agents, repos, boards, perBoard }
}

export async function previewImport(deps: ImportDeps, raw: unknown): Promise<ImportPreview> {
  const file = parseExport(raw)
  const now = await current(deps)
  const flag = deps.configDir === souzuHome() ? '' : ` --config ${configFileIn(deps.configDir)}`
  const missing = file.plugins
    .filter((p) => !pluginInstalled(p, deps.configDir))
    .map((plugin) => ({
      plugin,
      install: `souzu plugin add ${officialPluginSpec(plugin)}${flag}`,
    }))
  const installed = (p: string) => !missing.some((m) => m.plugin === p)
  const secrets: ImportSecret[] = []
  for (const [name, agent] of Object.entries(file.agents)) {
    if (!installed(agent.plugin)) continue
    const form = await formOf('runner', agent.plugin, deps.configDir)
    secrets.push(
      ...secretsOf(
        'agents',
        `${name}:`,
        `Agent ${name}`,
        agent.options,
        form,
        now.agents.settings[name],
        agent.plugin,
      ),
    )
  }
  for (const [name, key] of Object.entries(file.repos.keys))
    if (key === '')
      secrets.push({
        id: `repos:${name}`,
        pick: 'repos',
        label: `SSH key ${name}`,
        required: true,
        kept: now.repos.settings.keys[name] !== undefined,
      })
  for (const b of file.boards) {
    if (!installed(b.tracker.plugin)) continue
    const form = await formOf('tracker', b.tracker.plugin, deps.configDir)
    secrets.push(
      ...secretsOf(
        `tracker@${b.id}`,
        '',
        `${b.name} tracker`,
        b.tracker.options,
        form,
        now.perBoard.get(b.id)?.tracker.settings,
        b.tracker.plugin,
      ),
    )
  }
  return { fresh: await isFresh(deps.store), parts: partsOf(file), missing, secrets }
}

// Checks the whole import against this instance before writing any of it, then writes the
// picked parts as new versions of their documents (D167). The engine has to read them again
// after: start.ts restarts it, as for a store switch.
export async function applyImport(
  deps: ImportDeps,
  actor: Account | undefined,
  raw: unknown,
  picks: readonly string[],
  given: Readonly<Record<string, string>>,
): Promise<{ written: string[] }> {
  const { store, secrets, configDir } = deps
  const file = parseExport(raw)
  const offered = new Set(partsOf(file).map((p) => p.pick))
  for (const p of picks) if (!offered.has(p)) fail(`${p} is not in this file`)
  if (picks.length === 0) fail('pick at least one part to import')
  const picked = (p: string) => picks.includes(p)
  // A Run belongs to the settings it started on, as on a store switch (D131).
  if ((await store.liveRuns()).length > 0)
    fail('agents are running: stop them before importing settings')
  const needed = [
    ...(picked('agents') ? Object.values(file.agents).map((a) => a.plugin) : []),
    ...file.boards.filter((b) => picked(`tracker@${b.id}`)).map((b) => b.tracker.plugin),
  ]
  const absent = [...new Set(needed)].filter((p) => !pluginInstalled(p, configDir))
  if (absent.length > 0)
    fail(`install these plugins first: ${absent.map((p) => officialPluginSpec(p)).join(', ')}`)
  const now = await current(deps)
  const typed = (id: string): string | undefined => given[id]

  // The agents rules end up choosing from.
  let agents: AgentsSettings = now.agents.settings
  if (picked('agents')) {
    agents = {}
    for (const [name, agent] of Object.entries(file.agents)) {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(name))
        fail(`agent name ${name}: lowercase letters, digits and dashes`)
      const form = await formOf('runner', agent.plugin, configDir)
      const options = filled(
        agent.options,
        form,
        (key) => typed(`agents:${name}:${key}`),
        now.agents.settings[name],
        agent.plugin,
        `agent ${name}`,
      )
      const missing = checkRequired(options, form)
      if (missing !== undefined) fail(`agent ${name}: ${missing}`)
      agents[name] = { plugin: agent.plugin, options }
    }
  }
  const agentNames = Object.keys(agents)

  let repos = now.repos.settings
  if (picked('repos')) {
    const keys: Record<string, { key: string }> = {}
    for (const [name, key] of Object.entries(file.repos.keys)) {
      const value = typed(`repos:${name}`) ?? (key === '' ? '' : expanded(key, `SSH key ${name}`))
      // Blank keeps this instance's key of that name; parseRepos asks for one it lacks.
      keys[name] = { key: value }
    }
    repos = parseRepos({ keys, repos: file.repos.repos }, now.repos.settings)
  }

  // Boards: the file's list when picked, people kept from a board of the same id here.
  let boards: Board[] = now.boards.boards
  if (picked('boards')) {
    boards = file.boards.map((b) => {
      const here = now.boards.boards.find((h) => h.id === b.id)
      return {
        id: b.id,
        name: b.name,
        ...(here?.people === undefined ? {} : { people: here.people }),
      }
    })
    const problems = boardProblems(boards)
    if (problems.length > 0) fail(problems.join('; '))
  }
  for (const b of file.boards)
    for (const part of BOARD_PARTS)
      if (picked(`${part}@${b.id}`) && !boards.some((h) => h.id === b.id))
        fail(`there is no board ${b.name} here: pick Boards too to add it`)

  const trackers = new Map<string, TrackerSettings>()
  for (const b of boards) {
    const inFile = file.boards.find((f) => f.id === b.id)
    const before = now.perBoard.get(b.id)?.tracker.settings
    if (inFile !== undefined && picked(`tracker@${b.id}`)) {
      const form = await formOf('tracker', inFile.tracker.plugin, configDir)
      const options = filled(
        inFile.tracker.options,
        form,
        (key) => typed(`tracker@${b.id}:${key}`),
        before,
        inFile.tracker.plugin,
        `${b.name} tracker`,
      )
      const missing = checkRequired(options, form)
      if (missing !== undefined) fail(`${b.name} tracker: ${missing}`)
      trackers.set(b.id, { plugin: inFile.tracker.plugin, options })
    } else if (before !== undefined) trackers.set(b.id, before)
  }

  const instanceRaw = picked('instance')
    ? file.instance
    : ((await store.latestSettings('instance'))?.value ?? {})
  const instance = parseInstance(
    instanceRaw,
    pollDefaultFor([...trackers.values()].map((t) => t.plugin)),
  )

  // Every board's flow is checked against the agents and attempts it will run on, the ones not
  // imported too: dropping an agent their rules use is refused as on the Agents page.
  const flows = new Map<string, unknown>()
  for (const b of boards) {
    const inFile = file.boards.find((f) => f.id === b.id)
    const scoped = scopedStore(store, b.id)
    const flow =
      inFile !== undefined && picked(`flow@${b.id}`) ? inFile.flow : await flowOf(scoped, agents)
    try {
      const parsed = parseFlow(flow, {
        agents: agentNames,
        defaultMaxAttempts: instance.limits.defaultMaxAttempts,
      })
      // On a board running now with its tracker staying, the flow must not strand its cards.
      const runtime = deps.boards?.all().find((r) => r.board.id === b.id)
      if (runtime !== undefined && picked(`flow@${b.id}`) && !picked(`tracker@${b.id}`)) {
        const left = await strandedUnits(
          runtime.tracker.port,
          runtime.flow.current().statuses,
          parsed.statuses,
        )
        if (left.length > 0)
          fail(`move these off the statuses the flow drops or rekeys: ${left.join(', ')}`)
      }
    } catch (e) {
      fail(`${b.name} workflow: ${e instanceof Error ? e.message : String(e)}`)
    }
    if (picked(`flow@${b.id}`)) flows.set(b.id, flow)
  }

  // A tracker that changes needs an empty board, as on the Tracker page; then it has to open
  // and be nobody else's.
  for (const [id, settings] of trackers) {
    if (!picked(`tracker@${id}`)) continue
    const name = boards.find((b) => b.id === id)?.name ?? id
    const runtime = deps.boards?.all().find((r) => r.board.id === id)
    if (runtime !== undefined) {
      const was = runtime.tracker.current()
      const form = await formOf('tracker', settings.plugin, configDir)
      const secret = secretKeys(form, settings.options, was.options)
      const strip = (o: Raw) => withoutSecrets(o, secret)
      if (
        was.plugin !== settings.plugin ||
        !sameOptions(strip(was.options), strip(settings.options))
      ) {
        const ids = runtime.flow
          .current()
          .workflow.statuses.map((s) => s.id)
          .filter((s) => !runtime.flow.unmatched.includes(s))
        const left = await runtime.tracker.port.list('item', ids)
        if (left.length > 0)
          fail(
            `${name}: empty the board before its tracker changes; its items do not move over: ${left
              .map((i) => i.ref)
              .join(', ')}`,
          )
      }
    }
    const problem = await deps.probeTracker(id, settings)
    if (problem !== undefined) fail(`${name} tracker: ${problem}`)
  }

  // Everything checked: written one document after another, each a new version in its history.
  const by = actor?.displayName ?? 'souzu start --import'
  const version = async (s: StorePort, doc: Parameters<StorePort['latestSettings']>[0]) =>
    (await s.latestSettings(doc))?.version
  const sealOptions = async (role: 'runner' | 'tracker', p: PluginSettings): Promise<Raw> => {
    const form = await formOf(role, p.plugin, configDir)
    return mapSecrets(p.options, secretKeys(form, p.options), (v) => secrets.seal(v))
  }
  const written: string[] = []
  if (picked('agents')) {
    const sealed: AgentsSettings = {}
    for (const [name, a] of Object.entries(agents))
      sealed[name] = { plugin: a.plugin, options: await sealOptions('runner', a) }
    await store.saveSettings('agents', await version(store, 'agents'), sealed, by)
    written.push('agents')
  }
  if (picked('instance')) {
    await store.saveSettings('instance', await version(store, 'instance'), instanceRaw, by)
    written.push('instance')
  }
  if (picked('repos')) {
    const sealed: ReposSettings = {
      keys: Object.fromEntries(
        Object.entries(repos.keys).map(([name, key]) => [name, secrets.seal(key)]),
      ),
      repos: repos.repos,
    }
    await store.saveSettings('repos', await version(store, 'repos'), sealed, by)
    written.push('repos')
  }
  if (picked('boards')) {
    await store.saveSettings('boards', await version(store, 'boards'), boards, by)
    written.push('boards')
  }
  for (const b of boards) {
    const scoped = scopedStore(store, b.id)
    const tracker = trackers.get(b.id)
    if (tracker !== undefined && picked(`tracker@${b.id}`)) {
      await scoped.saveSettings(
        'tracker',
        await version(scoped, 'tracker'),
        { plugin: tracker.plugin, options: await sealOptions('tracker', tracker) },
        by,
      )
      written.push(`tracker@${b.id}`)
    }
    if (flows.has(b.id)) {
      await scoped.saveSettings('flow', await version(scoped, 'flow'), flows.get(b.id), by)
      written.push(`flow@${b.id}`)
    }
  }
  return { written }
}

// What the board's Export and Import call, bound to the engine that is up (start.ts).
export interface SettingsIO {
  export(): Promise<SettingsExport>
  fresh(): Promise<boolean>
  preview(raw: unknown): Promise<ImportPreview>
  // Writes, then has the engine start again on what it wrote.
  apply(
    actor: Account,
    raw: unknown,
    picks: readonly string[],
    given: Readonly<Record<string, string>>,
  ): Promise<{ written: string[] }>
}
