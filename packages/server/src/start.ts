import { serve, type ServerType } from '@hono/node-server'
import {
  clearHeartbeat,
  needsSetup,
  scopedStore,
  unmatchedStatuses,
  type Board,
  type Clock,
  type TrackerPort,
} from '@souzu/core'
import { once } from 'node:events'
import { mkdirSync, readFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createApp, type AppAuth } from './app'
import { createLiveBoards, readBoards, type BoardRuntime, type LiveBoards } from './boards'
import { isLoopback, loadConfig, type Config } from './config'
import { createLiveAgents, readAgentSettings } from './agent-settings'
import { createLiveAssistant } from './assistant'
import { createLiveRepos, readRepoSettings } from './repos'
import { createApprovals } from './approvals'
import { engineCheck, engineIdOf, printFindings, trackerChecks } from './doctor'
import { createEngine } from './engine'
import { engineOn, releasePidFile, runningPid, writePidFile } from './engine-process'
import { loadFlow } from './flow'
import { loadInstance, pollDefaultFor } from './instance'
import { loadAuth, loadStore, NO_STATUSES } from './plugin-loader'
import { loadSecrets } from './secrets'
import {
  createLiveTracker,
  openTracker,
  readTrackerSettings,
  sharedPlace,
  type TrackerSettings,
} from './tracker-settings'
import {
  applyImport,
  exportParts,
  exportSettings,
  isFresh,
  previewImport,
  type ImportDeps,
  type SettingsIO,
} from './settings-export'
import { endOrphans } from './orphans'
import { createRunTokens } from './run-tokens'
import { createLoginThrottle, createSetupToken, createSignIns } from './sign-ins'
import { createStoreSettings } from './store-settings'

export interface StartOptions {
  // The built board, served at / when set; in development Vite serves it instead.
  webDir?: string
  // `start --host`: open to every address (D157).
  host?: boolean
  // `start --import <file>` or SOUZU_IMPORT: a settings export taken in at the first start
  // while the instance is fresh, skipped once anything was saved (D167).
  import?: string
}

// `souzu start`: loads everything the config names, refuses on what the file gets wrong, then
// serves and polls until the process is stopped. A store picked on the Store page brings the
// whole engine back up on it, in this same process (D131).
export async function startEngine(
  configPath: string | undefined,
  clock: Clock,
  options: StartOptions = {},
): Promise<void> {
  let up = await boot(configPath, clock, options)
  // Only the first start takes the file: a restart after a save must not put it back.
  const { import: _taken, ...again } = options
  void (async () => {
    for (;;) {
      await up.restarting
      up = await boot(configPath, clock, again)
    }
  })().catch((e: unknown) => {
    console.error(`starting again on the new store: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  })
}

// What a stop signal does to the engine up now; bound once, whichever boot it is.
let stopping: (() => Promise<void>) | undefined

// The engine before this one can still be letting go of the port, as under `pnpm dev`.
const PORT_TRIES = 30
const PORT_RETRY_MS = 100

// Listens, or says what has the port. fetch answers from then on.
export async function takePort(
  { host, port, dataDir }: Pick<Config, 'host' | 'port' | 'dataDir'>,
  fetch: Parameters<typeof serve>[0]['fetch'],
): Promise<ServerType> {
  for (let left = PORT_TRIES; ; left--) {
    const server = serve({ fetch, port, hostname: host })
    try {
      await once(server, 'listening')
      return server
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e
      if (left > 0) {
        await sleep(PORT_RETRY_MS)
        continue
      }
      const listening = urlOf(host, port)
      const pid = runningPid(dataDir)
      throw new Error(
        pid === undefined
          ? `${listening} is taken by another program: free it, or set server.port`
          : `souzu is already running on ${dataDir} (pid ${pid}): open ${listening}, or souzu stop first`,
      )
    }
  }
}

// Another port does not make it another engine: the store, the agents and the trackers are the
// same. Given as long as the port, for one that is stopping.
async function assertAlone(dataDir: string): Promise<void> {
  for (let left = PORT_TRIES; ; left--) {
    const pid = await engineOn(dataDir)
    if (pid === undefined) return
    if (left === 0)
      throw new Error(`souzu is already running on ${dataDir} (pid ${pid}): souzu stop first`)
    await sleep(PORT_RETRY_MS)
  }
}

const urlOf = (host: string, port: number): string =>
  `http://${host.includes(':') ? `[${host}]` : host}:${port}`

// Resolves once the engine is up. restarting settles after a restart was asked for and this
// engine is down; it is wrapped, as an async function returning a promise would wait for it.
async function boot(
  configPath: string | undefined,
  clock: Clock,
  options: StartOptions,
): Promise<{ restarting: Promise<void> }> {
  const config = loadConfig(configPath, undefined, { host: options.host === true })
  // Before the store, the agents left running and the trackers: with an engine already on this
  // port, all of them are that engine's. What is asked meanwhile waits for the board.
  let serveApp: (app: ReturnType<typeof createApp>) => void = () => {}
  const app = new Promise<ReturnType<typeof createApp>>((r) => {
    serveApp = r
  })
  const server = await takePort(config, async (request, env) => (await app).fetch(request, env))
  try {
    await assertAlone(config.dataDir)
  } catch (e) {
    server.close()
    throw e
  }
  const base = { clock, configDir: config.configDir, dataDir: config.dataDir }
  // The store holds the flows, and a flow says how its tracker keys its statuses, so the store
  // comes first; the mapping it hands plugins follows every save (D91). A store sees none of it.
  const store = await loadStore(config.store.plugin, config.store.options, config.configDir, {
    ...base,
    statuses: NO_STATUSES,
  })
  const secrets = loadSecrets(config.dataDir)
  const engineId = engineIdOf(config.dataDir)
  // Set once every board is open; an import at start opens trackers before that.
  let boards: LiveBoards | undefined
  // Opens a tracker the way a board does, to see that it runs there before any of it is saved.
  let pollSeconds = (plugin: string): number => pollDefaultFor([plugin]).pollSeconds
  const otherBoards = (id: string) =>
    (boards?.all() ?? [])
      .filter((r) => r.board.id !== id)
      .map((r) => ({ name: r.board.name, place: r.tracker.place() }))
  const probeTracker = async (
    board: string,
    settings: TrackerSettings,
  ): Promise<string | undefined> => {
    const dataDir = join(config.dataDir, 'boards', board)
    mkdirSync(dataDir, { recursive: true })
    let opened: Awaited<ReturnType<typeof openTracker>>
    try {
      opened = await openTracker(settings, {
        configDir: config.configDir,
        ctx: { ...base, dataDir, board, statuses: NO_STATUSES },
        store: scopedStore(store, board),
        storePlugin: config.store.plugin,
      })
    } catch (e) {
      return e instanceof Error ? e.message : String(e)
    }
    const { tracker, source } = opened
    const shared = sharedPlace(source, otherBoards(board))
    if (shared !== undefined) return shared
    return (
      await engineCheck(tracker, clock, `${engineId}#${board}`, pollSeconds(settings.plugin))
    )[0]?.message
  }
  const importDeps: ImportDeps = {
    store,
    secrets,
    clock,
    configDir: config.configDir,
    dataDir: config.dataDir,
    storePlugin: config.store.plugin,
    probeTracker,
  }
  if (options.import !== undefined) {
    if (await isFresh(store)) {
      const raw: unknown = JSON.parse(readFileSync(options.import, 'utf8'))
      const { parts } = await previewImport(importDeps, raw)
      const { written } = await applyImport(
        importDeps,
        undefined,
        raw,
        parts.map((p) => p.pick),
        {},
      )
      console.log(`imported ${options.import}: ${written.join(', ')}`)
    } else
      console.log(`skipped importing ${options.import}: this instance already has settings saved`)
  }
  const savedBoards = await readBoards(store)
  const firstTracker = await Promise.all(
    savedBoards.boards.map(
      async (b) =>
        (
          await readTrackerSettings(
            scopedStore(store, b.id),
            secrets,
            config.configDir,
            config.store.plugin,
          )
        ).settings.plugin,
    ),
  )
  const instance = await loadInstance(store, pollDefaultFor(firstTracker))
  pollSeconds = () => instance.current().pollSeconds
  const savedAgents = await readAgentSettings(store, secrets, config.configDir)
  const repos = createLiveRepos(
    { store, secrets, clock, dataDir: config.dataDir },
    await readRepoSettings(store, secrets),
  )
  // Fetched behind the start: a Run waits for the one it needs anyway (D120).
  void repos.sync(0)
  // A plugin fetching from git uses the keys on the Repositories page (D120).
  const gitAccess = (url: string) => repos.access(url)
  const agents = await createLiveAgents(
    {
      store,
      flows: () => boards?.all().map((r) => r.flow) ?? [],
      secrets,
      ctx: { ...base, statuses: NO_STATUSES, gitAccess },
    },
    savedAgents,
  )
  // The engine before this one died with agents running: they write to workspaces and the
  // tracker unsupervised until ended (D137).
  for (const r of await endOrphans(store, clock))
    console.log(`ended the agent a previous engine left running: Run ${r.id} on ${r.target}`)
  let restart = (): void => {}
  const restarting = new Promise<void>((r) => {
    restart = r
  })
  const storeSettings = createStoreSettings({
    store,
    current: { ...config.store, source: config.storeSource },
    secrets,
    clock,
    configDir: config.configDir,
    dataDir: config.dataDir,
    signsIn: config.auth !== undefined,
    // Late enough for the page to get its answer, setup link included.
    restart: () => setTimeout(restart, 200),
  })
  const tokens = createRunTokens()
  // Allowing a call for good is a save of its agent on the Agents page (D107).
  const approvals = createApprovals(clock, (actor, a) =>
    agents.allow(actor, a.agent, { tool: a.tool, input: a.input }),
  )
  // Agents run on this machine: an engine bound to every address is reached on loopback, one
  // bound to a single address only there.
  const wildcard = config.host === '0.0.0.0' || config.host === '::'
  const agentHost =
    wildcard || isLoopback(config.host)
      ? '127.0.0.1'
      : config.host.includes(':')
        ? `[${config.host}]`
        : config.host
  // The board's assistant reaches the user MCP where agents reach theirs (D205).
  const assistant = await createLiveAssistant({
    store,
    agents,
    dataDir: config.dataDir,
    mcpUrl: `http://${agentHost}:${config.port}/mcp`,
  })

  // Everything a board runs on (D155): its share of the store, its own folder for what a
  // tracker keeps in files (sqlite's tracker.db) and for its workspaces, its own heartbeat.
  const open = async (board: Board): Promise<BoardRuntime> => {
    const boardStore = scopedStore(store, board.id)
    const dataDir = join(config.dataDir, 'boards', board.id)
    mkdirSync(dataDir, { recursive: true })
    const id = `${engineId}#${board.id}`
    const flow = await loadFlow(boardStore, {
      agents: Object.keys(agents.current()),
      defaultMaxAttempts: instance.current().limits.defaultMaxAttempts,
    })
    const otherEngine = async (t: TrackerPort) =>
      (await engineCheck(t, clock, id, instance.current().pollSeconds))[0]?.message
    const tracker = await createLiveTracker(
      {
        store: boardStore,
        board: () => boards?.all().find((r) => r.board.id === board.id)?.board ?? board,
        flow,
        secrets,
        ctx: { ...base, dataDir, board: board.id, gitAccess },
        storePlugin: config.store.plugin,
        engineId: id,
        otherEngine,
        otherBoards: () => otherBoards(board.id),
        switched: () =>
          instance.rebase(
            pollDefaultFor(boards?.all().map((r) => r.tracker.current().plugin) ?? []),
          ),
      },
      await readTrackerSettings(boardStore, secrets, config.configDir, config.store.plugin),
    )
    const second = await otherEngine(tracker.port)
    if (second !== undefined) throw new Error(`board ${board.name}: ${second}`)
    flow.unmatched = await unmatchedStatuses(tracker.port, flow.current().statuses)
    // All of it is put right on the settings pages, so it is only printed (D95).
    printFindings(
      (await trackerChecks(tracker.port, tracker.current().plugin, flow)).map((f) => ({
        ...f,
        where: `${f.where} on ${board.name}`,
      })),
    )
    const engine = createEngine({
      tracker: tracker.port,
      store: boardStore,
      clock,
      flow,
      limits: () => instance.current().limits,
      workspaceRoot: join(dataDir, 'workspaces'),
      repos,
      logDir: join(config.dataDir, 'logs'),
      runners: () => agents.runners(),
      blockedAgents: () => agents.blocked(),
      syncSource: (failed) => tracker.sync(failed),
      othersLive: async () =>
        (await store.liveRuns()).length - (await boardStore.liveRuns()).length,
      tokens,
      approvals,
      mcpUrl: `http://${agentHost}:${config.port}/agent-mcp`,
      engineId: id,
      board: board.id,
    })
    return { board, store: boardStore, flow, tracker, engine }
  }
  const live = await createLiveBoards(
    {
      store,
      open,
      async close(r) {
        await r.engine.settled()
        await clearHeartbeat(r.tracker.port, `${engineId}#${r.board.id}`).catch(() => {})
      },
    },
    savedBoards,
  )
  boards = live
  importDeps.boards = live
  printFindings(await agents.check())
  const exportDeps = {
    store,
    secrets,
    configDir: config.configDir,
    storePlugin: config.store.plugin,
  }
  const settingsIO: SettingsIO = {
    exportParts: () => exportParts(exportDeps),
    export: (picks) => exportSettings(exportDeps, picks),
    preview: (raw) => previewImport(importDeps, raw),
    async apply(actor, raw, picks, given, into, literals) {
      const done = await applyImport(importDeps, actor, raw, picks, given, into, literals)
      // Every page reads what it saved again, as after a store switch (D131).
      setTimeout(restart, 200)
      return done
    },
  }

  let auth: AppAuth | undefined
  let setupToken: string | undefined
  if (config.auth !== undefined) {
    const port = await loadAuth(config.auth.plugin, config.auth.options, config.configDir, {
      ...base,
      statuses: NO_STATUSES,
      store,
    })
    mkdirSync(config.dataDir, { recursive: true })
    const setup = createSetupToken(config.dataDir, await needsSetup(store))
    setupToken = setup.token
    auth = {
      port,
      signIns: createSignIns(store, clock, config.auth),
      throttle: createLoginThrottle(),
      setup,
      ...(config.auth.ttlSeconds === undefined ? {} : { ttlSeconds: config.auth.ttlSeconds }),
    }
  }

  const listening = urlOf(config.host, config.port)
  // Bound to every address, this machine opens it at localhost: 0.0.0.0 is no address to open.
  const local = wildcard ? `http://localhost:${config.port}` : listening
  const boardUrl = config.publicUrl ?? (options.webDir === undefined ? undefined : local)
  serveApp(
    createApp({
      clock,
      boards: live,
      store,
      storeSettings,
      settingsIO,
      instance,
      agentSettings: agents,
      assistant,
      repos,
      approvals,
      tokens,
      ...(auth === undefined ? {} : { auth }),
      ...(config.publicUrl === undefined ? {} : { publicUrl: config.publicUrl }),
      ...(agentHost === '127.0.0.1' ? {} : { agentHost }),
      ...(options.webDir === undefined ? {} : { webDir: options.webDir }),
    }),
  )
  // A clean stop frees each board's project at once instead of three poll rounds later.
  const release = async (): Promise<void> => {
    for (const r of live.all())
      await clearHeartbeat(r.tracker.port, `${engineId}#${r.board.id}`).catch((e: unknown) =>
        console.error(`clearing the heartbeat of ${r.board.name}: ${String(e)}`),
      )
  }
  if (stopping === undefined)
    for (const signal of ['SIGINT', 'SIGTERM'] as const)
      process.once(signal, () => {
        releasePidFile(config.dataDir)
        void stopping?.().finally(() => process.exit(0))
      })
  stopping = () => {
    // The port first: the next engine may already be waiting for it.
    server.close()
    return release()
  }
  // One round goes through the boards one after another, so two never claim the same free slot
  // under the machine's limit (D155).
  const round = async (): Promise<void> => {
    for (const r of live.all()) await r.engine.tick()
  }
  // The first round runs at start, so Runs a crash left behind are recovered right away.
  await round()
  let down = false
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  // Each wait reads the interval again, so a save on the General page needs no restart.
  const poll = (): void => {
    if (down) return
    pollTimer = setTimeout(() => void round().finally(poll), instance.current().pollSeconds * 1000)
  }
  poll()
  // Stop reaches the agent within a second, not a poll interval later.
  const enforcer = setInterval(() => {
    for (const r of live.all()) void r.engine.enforce()
  }, 1000)
  console.log(`data dir: ${config.dataDir}`)
  for (const r of live.all())
    console.log(
      `board ${r.board.name}: tracker ${r.tracker.current().plugin}, flow ${
        r.flow.saved().version === undefined
          ? 'the default, never saved'
          : `version ${r.flow.saved().version}`
      }, rules ${
        r.flow
          .current()
          .rules.map((rule) => rule.id)
          .join(', ') || 'none'
      }`,
    )
  console.log(
    `store: ${config.store.plugin}${config.storeSource === 'board' ? ' (picked on the Store page)' : ''}`,
  )
  console.log(`auth: ${config.auth?.plugin ?? 'none, nobody signs in'}`)
  if (setupToken !== undefined) {
    console.log(
      `no admin yet: sign in with setup token ${setupToken} (also in ${join(config.dataDir, 'setup-token')})`,
    )
    if (boardUrl !== undefined)
      console.log(`or open ${boardUrl}/?setup=${encodeURIComponent(setupToken)}`)
  }
  console.log(`souzu listening on ${listening}`)
  // Bound to every address, the ones others on the network open, as Vite lists them.
  if (wildcard)
    for (const nic of Object.values(networkInterfaces()).flat())
      if (nic !== undefined && nic.family === 'IPv4' && !nic.internal)
        console.log(`network: http://${nic.address}:${config.port}`)
  if (config.publicUrl !== undefined) console.log(`public url: ${config.publicUrl}`)
  else if (boardUrl !== undefined) console.log(`board: ${boardUrl}`)
  writePidFile(config.dataDir)
  return {
    restarting: restarting.then(async () => {
      down = true
      clearTimeout(pollTimer)
      clearInterval(enforcer)
      const closed = new Promise<void>((r) => server.close(() => r()))
      if ('closeAllConnections' in server) server.closeAllConnections()
      await closed
      await release()
      console.log('store changed on the Store page: starting again')
    }),
  }
}
