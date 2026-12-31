import {
  boardProblems,
  InvalidInput,
  MAIN_BOARD,
  parseRoadmapSettings,
  scopedStore,
  strandedUnits,
  type Account,
  type Board,
  type Clock,
  type EstimateScale,
  type OptionsForm,
  type StorePort,
} from '@souzu/core'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { buildRunners, readAgentSettings, type AgentsSettings } from './agent-settings'
import { readBoards, type LiveBoards } from './boards'
import { configFileIn, souzuHome } from './config'
import { defaultFlow, parseFlow } from './flow'
import { parseInstance, pollDefaultFor } from './instance'
import { parseAssistant, type AssistantSettings } from './assistant'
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
import { loadRunnerForm, loadTrackerForm, NO_STATUSES, pluginInstalled } from './plugin-loader'
import {
  gitAccessOf,
  parseRepos,
  readRepoSettings,
  writeKeyFiles,
  type ReposSettings,
} from './repos'
import type { Secrets } from './secrets'
import {
  parseSprintWeeks,
  parseAcceptanceCriteria,
  parseEstimates,
  readTrackerSettings,
  type TrackerSettings,
} from './tracker-settings'

// The settings export (D167): one JSON file with the parts of an instance's settings its admin
// picked (D196), its secrets left blank, for handing them to someone else or carrying them to
// another store. Accounts, sessions, tokens, cards and the startup settings never go in it.

const VERSION = 1

interface PluginSettings {
  plugin: string
  options: Raw
}

// Each part is there only when it was picked on export; one key per part.
export interface SettingsExport {
  souzu: 'settings'
  version: typeof VERSION
  // Every plugin the agents and trackers in it run on, for the other side to install first.
  plugins: string[]
  // As the General page saved it; never offered when it never was.
  instance?: unknown
  // As the Assistant page saved it (D205); never offered when it never was.
  assistant?: unknown
  agents?: Record<string, PluginSettings>
  // A key's name with its private key blank; a ${VAR} there is read at import.
  repos?: { keys: Record<string, string>; repos: ReposSettings['repos'] }
  // The board list, which replaces this instance's whole. Kept apart from each board's flow
  // and tracker, so a file with one board's flow does not carry a list of that board alone.
  boards?: { id: string; name: string }[]
  // By board id, with the board's name to show it by.
  flows?: Record<string, { name: string; flow: unknown }>
  // A board's roadmap settings, only where they were saved (D209).
  roadmaps?: Record<string, { name: string; roadmap: unknown }>
  trackers?: Record<
    string,
    {
      name: string
      sprintWeeks?: number
      acceptanceCriteria?: true
      estimates?: EstimateScale
    } & PluginSettings
  >
}

// A part of the settings, the same on export and import: the instance's own documents, the
// board list, and each board's flow and tracker as the store names them.
type Pick = string

export interface Part {
  pick: Pick
  label: string
  // The board in the file a flow or tracker belongs to; its label then names only the part.
  board?: { id: string; name: string }
}

export interface ImportSecret {
  // What the import is sent back under: `<pick>:<where>`.
  id: string
  pick: Pick
  label: string
  required: boolean
  // This instance has one to keep: the same agent, board or key on the same plugin.
  kept: boolean
  // A tracker's: the boards here whose tracker on the same plugin has one, for when it goes
  // into a board other than its own.
  keptOn?: string[]
}

export interface ImportPreview {
  // Nothing saved here yet beyond the default flow init writes: what the first page offers.
  fresh: boolean
  parts: Part[]
  // Plugins the file needs that this instance does not have, with the command adding each.
  missing: { plugin: string; install: string }[]
  secrets: ImportSecret[]
  // What a board in the file can go into: this instance's boards, or the file's list when
  // Boards is picked, since that list then replaces this one.
  targets: { here: { id: string; name: string }[]; listed?: { id: string; name: string }[] }
}

export interface ImportDeps {
  // The whole store, accounts and every board's share.
  store: StorePort
  secrets: Secrets
  clock: Clock
  configDir: string
  dataDir: string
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

interface ExportDeps {
  store: StorePort
  secrets: Secrets
  configDir: string
  storePlugin: string
}

// Every part this instance has, as one file.
async function exportAll(deps: ExportDeps): Promise<SettingsExport> {
  const { store, secrets, configDir } = deps
  const agents = (await readAgentSettings(store, secrets, configDir)).settings
  const repos = (await readRepoSettings(store, secrets)).settings
  const boards = (await readBoards(store)).boards
  const flows: NonNullable<SettingsExport['flows']> = {}
  const roadmaps: NonNullable<SettingsExport['roadmaps']> = {}
  const trackers: NonNullable<SettingsExport['trackers']> = {}
  for (const b of boards) {
    const scoped = scopedStore(store, b.id)
    const tracker = (await readTrackerSettings(scoped, secrets, configDir, deps.storePlugin))
      .settings
    const form = await formOf('tracker', tracker.plugin, configDir)
    flows[b.id] = { name: b.name, flow: await flowOf(scoped, agents) }
    const roadmap = (await scoped.latestSettings('roadmap'))?.value
    if (roadmap !== undefined) roadmaps[b.id] = { name: b.name, roadmap }
    trackers[b.id] = {
      name: b.name,
      plugin: tracker.plugin,
      options: blanked(tracker.options, form),
      ...(tracker.sprintWeeks === undefined ? {} : { sprintWeeks: tracker.sprintWeeks }),
      ...(tracker.acceptanceCriteria === true ? { acceptanceCriteria: true as const } : {}),
      ...(tracker.estimates === undefined ? {} : { estimates: tracker.estimates }),
    }
  }
  const exported: NonNullable<SettingsExport['agents']> = {}
  for (const [name, agent] of Object.entries(agents))
    exported[name] = {
      plugin: agent.plugin,
      options: blanked(agent.options, await formOf('runner', agent.plugin, configDir)),
    }
  const instance = (await store.latestSettings('instance'))?.value
  const assistant = (await store.latestSettings('assistant'))?.value
  return {
    souzu: 'settings',
    version: VERSION,
    plugins: [],
    ...(instance === undefined ? {} : { instance }),
    ...(assistant === undefined ? {} : { assistant }),
    agents: exported,
    repos: {
      keys: Object.fromEntries(Object.keys(repos.keys).map((name) => [name, ''])),
      repos: repos.repos,
    },
    boards: boards.map((b) => ({ id: b.id, name: b.name })),
    flows,
    roadmaps,
    trackers,
  }
}

// What Export settings offers to pick: every part this instance has.
export async function exportParts(deps: ExportDeps): Promise<Part[]> {
  return partsOf(await exportAll(deps))
}

// The picked parts as a file; with no picks given, all of them.
export async function exportSettings(
  deps: ExportDeps,
  picks?: readonly string[],
): Promise<SettingsExport> {
  const all = await exportAll(deps)
  const offered = partsOf(all).map((p) => p.pick)
  const chosen = picks ?? offered
  for (const p of chosen) if (!offered.includes(p)) fail(`${p} is not a part of these settings`)
  if (chosen.length === 0) fail('pick at least one part to export')
  const picked = (p: string) => chosen.includes(p)
  const pickedOf = <T>(part: string, byBoard: Record<string, T>): Record<string, T> | undefined => {
    const kept = Object.entries(byBoard).filter(([id]) => picked(`${part}@${id}`))
    return kept.length === 0 ? undefined : Object.fromEntries(kept)
  }
  const agents = picked('agents') ? all.agents : undefined
  const flows = pickedOf('flow', all.flows ?? {})
  const roadmaps = pickedOf('roadmap', all.roadmaps ?? {})
  const trackers = pickedOf('tracker', all.trackers ?? {})
  return {
    souzu: 'settings',
    version: VERSION,
    plugins: [
      ...new Set([
        ...Object.values(agents ?? {}).map((a) => a.plugin),
        ...Object.values(trackers ?? {}).map((t) => t.plugin),
      ]),
    ],
    ...(picked('instance') ? { instance: all.instance } : {}),
    ...(picked('assistant') ? { assistant: all.assistant } : {}),
    ...(agents === undefined ? {} : { agents }),
    ...(picked('repos') ? { repos: all.repos } : {}),
    ...(picked('boards') ? { boards: all.boards } : {}),
    ...(flows === undefined ? {} : { flows }),
    ...(roadmaps === undefined ? {} : { roadmaps }),
    ...(trackers === undefined ? {} : { trackers }),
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
  const plugins = raw['plugins']
  if (!Array.isArray(plugins) || !plugins.every((p) => typeof p === 'string'))
    return fail('plugins must list plugin names')
  const agents = raw['agents']
  if (agents !== undefined && (!isObject(agents) || !Object.values(agents).every(isPluginSettings)))
    return fail('agents must map names to { plugin, options }')
  if (raw['assistant'] !== undefined && !isObject(raw['assistant']))
    return fail('assistant must be { agent, prompt }')
  const repos = raw['repos']
  if (repos !== undefined) {
    if (!isObject(repos) || !isObject(repos['keys']) || !isObject(repos['repos']))
      return fail('repos must be { keys, repos }')
    if (!Object.values(repos['keys']).every((k) => typeof k === 'string'))
      return fail('repos.keys must map names to a private key, blank or ${VAR}')
  }
  const boards = raw['boards']
  if (
    boards !== undefined &&
    (!Array.isArray(boards) ||
      !boards.every(
        (b) => isObject(b) && typeof b['id'] === 'string' && typeof b['name'] === 'string',
      ))
  )
    return fail('boards must list { id, name }')
  const named = (v: unknown): v is Raw => isObject(v) && typeof v['name'] === 'string'
  const flows = raw['flows']
  if (flows !== undefined && (!isObject(flows) || !Object.values(flows).every(named)))
    return fail('flows must map board ids to { name, flow }')
  const roadmaps = raw['roadmaps']
  if (roadmaps !== undefined && (!isObject(roadmaps) || !Object.values(roadmaps).every(named)))
    return fail('roadmaps must map board ids to { name, roadmap }')
  const trackers = raw['trackers']
  if (
    trackers !== undefined &&
    (!isObject(trackers) || !Object.values(trackers).every((t) => named(t) && isPluginSettings(t)))
  )
    return fail('trackers must map board ids to { name, plugin, options }')
  return raw as unknown as SettingsExport
}

// The boards the file has a flow, a roadmap or a tracker for, in the order it lists them.
const partBoards = (file: SettingsExport): string[] => [
  ...new Set([
    ...Object.keys(file.flows ?? {}),
    ...Object.keys(file.roadmaps ?? {}),
    ...Object.keys(file.trackers ?? {}),
  ]),
]

function partsOf(file: SettingsExport): Part[] {
  const { agents, repos, boards, flows, roadmaps, trackers } = file
  return [
    ...(file.instance === undefined ? [] : [{ pick: 'instance', label: 'General' }]),
    ...(agents === undefined
      ? []
      : [{ pick: 'agents', label: `Agents: ${Object.keys(agents).join(', ') || 'none'}` }]),
    ...(file.assistant === undefined ? [] : [{ pick: 'assistant', label: 'Assistant' }]),
    ...(repos === undefined
      ? []
      : [
          {
            pick: 'repos',
            label: `Repositories: ${Object.keys(repos.repos).join(', ') || 'none'}`,
          },
        ]),
    ...(boards === undefined
      ? []
      : [{ pick: 'boards', label: `Boards: ${boards.map((b) => b.name).join(', ')}` }]),
    ...partBoards(file).flatMap((id) => {
      const flow = flows?.[id]
      const roadmap = roadmaps?.[id]
      const tracker = trackers?.[id]
      const board = { id, name: flow?.name ?? roadmap?.name ?? tracker?.name ?? id }
      return [
        ...(flow === undefined ? [] : [{ pick: `flow@${id}`, label: 'Workflow', board }]),
        ...(roadmap === undefined ? [] : [{ pick: `roadmap@${id}`, label: 'Roadmap', board }]),
        ...(tracker === undefined
          ? []
          : [{ pick: `tracker@${id}`, label: `Tracker (${tracker.plugin})`, board }]),
      ]
    }),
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

// A secret written out in the file itself, not as ${VAR}: refused when the file came through a
// conversation, where the value would stay in the AI's log (D213).
function notLiteral(value: string, where: string, literals: boolean): string {
  if (!literals && value.replace(VAR, '').trim() !== '')
    fail(
      `${where}: a secret never goes through a conversation: leave it empty to keep the one set here, write it as \${VAR}, or import the file on the board and type it there`,
    )
  return value
}

// Whether the store holds nothing a person saved: no settings document, and at most the
// default flow that init or a store switch writes onto the main board (D114, D131).
export async function isFresh(store: StorePort): Promise<boolean> {
  for (const doc of ['instance', 'agents', 'repos', 'boards', 'assistant'] as const)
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
  literals: boolean,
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
          ? expanded(notLiteral(inFile, `${where} ${key}`, literals), `${where} ${key}`)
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
  for (const [name, agent] of Object.entries(file.agents ?? {})) {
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
  for (const [name, key] of Object.entries(file.repos?.keys ?? {}))
    if (key === '')
      secrets.push({
        id: `repos:${name}`,
        pick: 'repos',
        label: `SSH key ${name}`,
        required: true,
        kept: now.repos.settings.keys[name] !== undefined,
      })
  for (const [id, tracker] of Object.entries(file.trackers ?? {})) {
    if (!installed(tracker.plugin)) continue
    const form = await formOf('tracker', tracker.plugin, deps.configDir)
    const pick = `tracker@${id}`
    secrets.push(
      ...secretsOf(
        pick,
        '',
        `${tracker.name} tracker`,
        tracker.options,
        form,
        now.perBoard.get(id)?.tracker.settings,
        tracker.plugin,
      ).map((secret) => {
        const key = secret.id.slice(pick.length + 1)
        const keptOn = [...now.perBoard]
          .filter(
            ([, b]) =>
              b.tracker.settings.plugin === tracker.plugin &&
              getPath(b.tracker.settings.options, key) !== undefined,
          )
          .map(([board]) => board)
        return { ...secret, keptOn }
      }),
    )
  }
  const named = (b: { id: string; name: string }) => ({ id: b.id, name: b.name })
  return {
    fresh: await isFresh(deps.store),
    parts: partsOf(file),
    missing,
    secrets,
    targets: {
      here: now.boards.boards.map(named),
      ...(file.boards === undefined ? {} : { listed: file.boards.map(named) }),
    },
  }
}

// Builds the agents as the next start will, and lets them go again: one its runner turns down
// would keep the engine from coming up, and with it the page to put the agent right on.
async function tryAgents(
  deps: ImportDeps,
  agents: AgentsSettings,
  repos: ReposSettings,
): Promise<void> {
  mkdirSync(deps.dataDir, { recursive: true })
  // The keys the file brings are only in place after that start, and a plugin may need one.
  const keyed = mkdtempSync(join(deps.dataDir, 'import-'))
  try {
    writeKeyFiles(keyed, repos.keys)
    await buildRunners(agents, {
      clock: deps.clock,
      configDir: deps.configDir,
      dataDir: deps.dataDir,
      statuses: NO_STATUSES,
      gitAccess: (url) => gitAccessOf(repos, keyed, url),
    })
  } finally {
    rmSync(keyed, { recursive: true, force: true })
  }
}

// Checks the whole import against this instance before writing any of it, then writes the
// picked parts as new versions of their documents (D167). A board's flow and tracker go into
// the board of the same id here, or the one `into` names for it (D197). The engine has to read
// them again after: start.ts restarts it, as for a store switch.
export async function applyImport(
  deps: ImportDeps,
  actor: Account | undefined,
  raw: unknown,
  picks: readonly string[],
  given: Readonly<Record<string, string>>,
  into: Readonly<Record<string, string>> = {},
  // false: a secret written out in the file is refused, as for the user MCP (D213).
  literals = true,
): Promise<{ written: string[] }> {
  const { store, secrets, configDir } = deps
  const file = parseExport(raw)
  const offered = new Set(partsOf(file).map((p) => p.pick))
  for (const p of picks) if (!offered.has(p)) fail(`${p} is not in this file`)
  if (picks.length === 0) fail('pick at least one part to import')
  const picked = (p: string) => picks.includes(p)
  // A Run belongs to the settings it started on, as on a store switch (D131).
  const refuseRuns = async (): Promise<void> => {
    if ((await store.liveRuns()).length > 0)
      fail('agents are running: stop them before importing settings')
  }
  await refuseRuns()
  const needed = [
    ...(picked('agents') ? Object.values(file.agents ?? {}).map((a) => a.plugin) : []),
    ...Object.entries(file.trackers ?? {})
      .filter(([id]) => picked(`tracker@${id}`))
      .map(([, t]) => t.plugin),
  ]
  const absent = [...new Set(needed)].filter((p) => !pluginInstalled(p, configDir))
  if (absent.length > 0)
    fail(`install these plugins first: ${absent.map((p) => officialPluginSpec(p)).join(', ')}`)
  const now = await current(deps)
  const typed = (id: string): string | undefined => given[id]

  // The agents rules end up choosing from.
  let agents: AgentsSettings = now.agents.settings
  if (picked('agents') && file.agents !== undefined) {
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
        literals,
      )
      const missing = checkRequired(options, form)
      if (missing !== undefined) fail(`agent ${name}: ${missing}`)
      agents[name] = { plugin: agent.plugin, options }
    }
  }
  const agentNames = Object.keys(agents)
  // Its agent has to be one this instance will have; whether that one can chat shows once it
  // runs, and the page says so then.
  let assistant: AssistantSettings | undefined
  if (picked('assistant') && file.assistant !== undefined)
    try {
      assistant = parseAssistant(file.assistant, agentNames)
    } catch (e) {
      fail(`assistant: ${e instanceof Error ? e.message : String(e)}`)
    }

  let repos = now.repos.settings
  if (picked('repos') && file.repos !== undefined) {
    const keys: Record<string, { key: string }> = {}
    for (const [name, key] of Object.entries(file.repos.keys)) {
      const value =
        typed(`repos:${name}`) ??
        (key === ''
          ? ''
          : expanded(notLiteral(key, `SSH key ${name}`, literals), `SSH key ${name}`))
      // Blank keeps this instance's key of that name; parseRepos asks for one it lacks.
      keys[name] = { key: value }
    }
    repos = parseRepos({ keys, repos: file.repos.repos }, now.repos.settings)
  }

  // Boards: the file's list when picked, people kept from a board of the same id here.
  let boards: Board[] = now.boards.boards
  if (picked('boards') && file.boards !== undefined) {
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
  // Which board in the file each board here takes its flow and tracker from.
  const inFileName = (id: string) =>
    file.flows?.[id]?.name ?? file.roadmaps?.[id]?.name ?? file.trackers?.[id]?.name ?? id
  for (const from of Object.keys(into))
    if (!partBoards(file).includes(from)) fail(`${from} is not a board in this file`)
  const flowFrom = new Map<string, string>()
  const roadmapFrom = new Map<string, string>()
  const trackerFrom = new Map<string, string>()
  for (const id of partBoards(file)) {
    const to = into[id] ?? id
    const name = inFileName(id)
    for (const [part, from] of [
      ['flow', flowFrom],
      ['roadmap', roadmapFrom],
      ['tracker', trackerFrom],
    ] as const) {
      if (!picked(`${part}@${id}`)) continue
      const target = boards.find((h) => h.id === to)
      if (target === undefined)
        fail(
          to === id
            ? `there is no board ${name} here: pick Boards too to add it`
            : `there is no board ${to} here to take ${name}`,
        )
      const taken = from.get(to)
      if (taken !== undefined)
        fail(`${inFileName(taken)} and ${name} both put their ${part} into ${target?.name}`)
      from.set(to, id)
    }
  }

  const trackers = new Map<string, TrackerSettings>()
  for (const b of boards) {
    const source = trackerFrom.get(b.id)
    const inFile = source === undefined ? undefined : file.trackers?.[source]
    const before = now.perBoard.get(b.id)?.tracker.settings
    if (inFile !== undefined) {
      const form = await formOf('tracker', inFile.plugin, configDir)
      const options = filled(
        inFile.options,
        form,
        (key) => typed(`tracker@${source}:${key}`),
        before,
        inFile.plugin,
        `${b.name} tracker`,
        literals,
      )
      const missing = checkRequired(options, form)
      if (missing !== undefined) fail(`${b.name} tracker: ${missing}`)
      let sprintWeeks: number | undefined
      let acceptanceCriteria: true | undefined
      let estimates: EstimateScale | undefined
      try {
        sprintWeeks = parseSprintWeeks(inFile.sprintWeeks)
        acceptanceCriteria = parseAcceptanceCriteria(inFile.acceptanceCriteria)
        estimates = parseEstimates(inFile.estimates)
      } catch (e) {
        fail(`${b.name} tracker: ${e instanceof Error ? e.message : String(e)}`)
      }
      trackers.set(b.id, {
        plugin: inFile.plugin,
        options,
        ...(sprintWeeks === undefined ? {} : { sprintWeeks }),
        ...(acceptanceCriteria === undefined ? {} : { acceptanceCriteria }),
        ...(estimates === undefined ? {} : { estimates }),
      })
    } else if (before !== undefined) trackers.set(b.id, before)
  }

  // The boards running now that the file puts on another tracker, or on the same one elsewhere.
  const moving = new Set<string>()
  for (const [id, settings] of trackers) {
    const was = deps.boards
      ?.all()
      .find((r) => r.board.id === id)
      ?.tracker.current()
    if (was === undefined || !trackerFrom.has(id)) continue
    const form = await formOf('tracker', settings.plugin, configDir)
    const secret = secretKeys(form, settings.options, was.options)
    const strip = (o: Raw) => withoutSecrets(o, secret)
    if (was.plugin !== settings.plugin || !sameOptions(strip(was.options), strip(settings.options)))
      moving.add(id)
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
    const source = flowFrom.get(b.id)
    const inFile = source === undefined ? undefined : file.flows?.[source]
    const scoped = scopedStore(store, b.id)
    const flow = inFile !== undefined ? inFile.flow : await flowOf(scoped, agents)
    try {
      const parsed = parseFlow(flow, {
        agents: agentNames,
        defaultMaxAttempts: instance.limits.defaultMaxAttempts,
      })
      // On a board running now with its tracker staying, the flow must not strand its cards.
      const runtime = deps.boards?.all().find((r) => r.board.id === b.id)
      if (runtime !== undefined && inFile !== undefined && !moving.has(b.id)) {
        const left = await strandedUnits(
          runtime.tracker.every,
          runtime.flow.current().statuses,
          parsed.statuses,
        )
        if (left.length > 0)
          fail(
            `move these off the statuses the flow drops or rekeys, in the backlog and the archive too: ${left.join(', ')}`,
          )
      }
    } catch (e) {
      fail(`${b.name} workflow: ${e instanceof Error ? e.message : String(e)}`)
    }
    if (inFile !== undefined) flows.set(b.id, flow)
  }
  // A roadmap is checked whole, as its own save does, and keeps every phase type the board's
  // phases are (D209).
  const roadmaps = new Map<string, unknown>()
  for (const b of boards) {
    const source = roadmapFrom.get(b.id)
    const inFile = source === undefined ? undefined : file.roadmaps?.[source]
    if (inFile === undefined) continue
    let parsed: ReturnType<typeof parseRoadmapSettings>
    try {
      parsed = parseRoadmapSettings(inFile.roadmap)
    } catch (e) {
      return fail(`${b.name} roadmap: ${e instanceof Error ? e.message : String(e)}`)
    }
    const kept = new Set(parsed.phaseTypes.map((t) => t.id))
    const orphaned = (await scopedStore(store, b.id).roadmapPhases()).filter(
      (ph) => !kept.has(ph.type),
    )
    if (orphaned.length > 0)
      fail(`${b.name} roadmap: ${orphaned.length} of its phases are of a type the file drops`)
    roadmaps.set(b.id, parsed)
  }

  // A tracker that changes needs an empty board, as on the Tracker page; then it has to open
  // and be nobody else's.
  for (const [id, settings] of trackers) {
    if (!trackerFrom.has(id)) continue
    const name = boards.find((b) => b.id === id)?.name ?? id
    const runtime = deps.boards?.all().find((r) => r.board.id === id)
    if (runtime !== undefined && moving.has(id)) {
      const ids = runtime.flow
        .current()
        .workflow.statuses.map((s) => s.id)
        .filter((s) => !runtime.flow.unmatched.includes(s))
      const left = await runtime.tracker.every.list('item', ids)
      if (left.length > 0)
        fail(
          `${name}: empty the board before its tracker changes; its items do not move over: ${left
            .map((i) => i.ref)
            .join(', ')}`,
        )
    }
    const problem = await deps.probeTracker(id, settings)
    if (problem !== undefined) fail(`${name} tracker: ${problem}`)
  }

  if (picked('agents')) {
    await tryAgents(deps, agents, repos)
    // Fetching a plugin can take minutes, with rounds going on.
    await refuseRuns()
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
  if (assistant !== undefined) {
    await store.saveSettings('assistant', await version(store, 'assistant'), assistant, by)
    written.push('assistant')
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
    if (tracker !== undefined && trackerFrom.has(b.id)) {
      await scoped.saveSettings(
        'tracker',
        await version(scoped, 'tracker'),
        {
          plugin: tracker.plugin,
          options: await sealOptions('tracker', tracker),
          ...(tracker.sprintWeeks === undefined ? {} : { sprintWeeks: tracker.sprintWeeks }),
          ...(tracker.acceptanceCriteria === true ? { acceptanceCriteria: true as const } : {}),
          ...(tracker.estimates === undefined ? {} : { estimates: tracker.estimates }),
        },
        by,
      )
      written.push(`tracker@${b.id}`)
    }
    if (flows.has(b.id)) {
      await scoped.saveSettings('flow', await version(scoped, 'flow'), flows.get(b.id), by)
      written.push(`flow@${b.id}`)
    }
    if (roadmaps.has(b.id)) {
      await scoped.saveSettings('roadmap', await version(scoped, 'roadmap'), roadmaps.get(b.id), by)
      written.push(`roadmap@${b.id}`)
    }
  }
  return { written }
}

// What the board's Export and Import call, bound to the engine that is up (start.ts).
export interface SettingsIO {
  exportParts(): Promise<Part[]>
  // With no picks, every part.
  export(picks?: readonly string[]): Promise<SettingsExport>
  preview(raw: unknown): Promise<ImportPreview>
  // Writes, then has the engine start again on what it wrote.
  apply(
    actor: Account,
    raw: unknown,
    picks: readonly string[],
    given: Readonly<Record<string, string>>,
    into: Readonly<Record<string, string>>,
    // false: a secret written out in the file is refused (D213).
    literals?: boolean,
  ): Promise<{ written: string[] }>
}
