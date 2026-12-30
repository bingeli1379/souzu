import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import {
  ACCESS_LEVELS,
  addAttachment,
  clearDone,
  listSprints,
  listCompleted,
  completedIn,
  archiveItems,
  restoreItems,
  listArchived,
  readStatistics,
  doneInWeek,
  createSprint,
  enableBacklog,
  updateSprint,
  startSprint,
  holidaysOf,
  isDay,
  sprintDays,
  sprintDaysAfter,
  completeSprint,
  correctStatusTimes,
  type StatusTimeEdit,
  moveToSprint,
  type CarryOver,
  type SprintPatch,
  assertPassword,
  changeOwnPassword,
  addAccounts,
  createAccount,
  deleteAccount,
  assertEditsFlow,
  assertEditsInstance,
  Forbidden,
  listAccounts,
  needsSetup,
  resetPassword,
  setAccess,
  setDisabled,
  setUpFirstAdmin,
  signIn,
  type Access,
  type Account,
  type Clock,
  type AuthPort,
  deleteAttachment,
  deleteComment,
  isOwnComment,
  addComment,
  createItem,
  deleteItem,
  addTask,
  deleteTask,
  EditConflict,
  SettingsConflict,
  getItem,
  getTask,
  holdItem,
  InvalidInput,
  listBoard,
  MAX_ATTACHMENT_BYTES,
  moveItem,
  plansWork,
  setDueDate,
  setEstimate,
  estimateSteps,
  takesEstimates,
  readSprintStatistics,
  importJira,
  planJiraImport,
  type JiraImportChoices,
  rankItem,
  moveTask,
  NotFound,
  pauseEngine,
  releaseItem,
  answerItem,
  resumeEngine,
  StatusConflict,
  stopRun,
  updateItem,
  assignItem,
  setEpic,
  createEpic,
  renameEpic,
  deleteEpic,
  readRoadmap,
  saveRoadmapSettings,
  createCategory,
  renameCategory,
  deleteCategory,
  moveCategory,
  placeEpic,
  addPhase,
  updatePhase,
  deletePhase,
  epicItems,
  epicProgress,
  placedEpics,
  pushStatuses,
  updateTask,
  type Comment,
  type StorePort,
  type TrackerPort,
} from '@souzu/core'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { streamSSE } from 'hono/streaming'
import { AsyncLocalStorage } from 'node:async_hooks'
import { isIP } from 'node:net'
import { createAgentMcpServer } from './agent-mcp'
import { trackerChecks } from './doctor'
import { DEFAULT_FLOW, trackerStatuses } from './flow'
import type { LiveInstance } from './instance'
import type { StoreSettings } from './store-settings'
import type { BoardRuntime, LiveBoards } from './boards'
import { checkAgents, type LiveAgents } from './agent-settings'
import { fetchRepos, reposView, type LiveRepos } from './repos'
import type { Approvals, Decision } from './approvals'
import { applyPicks, flowPicks } from './flow-apply'
import { describeChanges } from './flow-changes'
import type { ChatUpdate, LiveAssistant } from './assistant'
import { createMcpServer } from './mcp'
import { TEMPLATES } from './prompts'
import type { RunTokens } from './run-tokens'
import type { SettingsIO } from './settings-export'
import type { LoginThrottle, SetupToken, SignIns } from './sign-ins'

// encodeURIComponent leaves ' ( ) * alone, which RFC 5987 does not allow unencoded.
const encodeRfc5987 = (value: string): string =>
  encodeURIComponent(value).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )

const INLINE_IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

export interface AppAuth {
  port: AuthPort
  signIns: SignIns
  throttle: LoginThrottle
  setup: SetupToken
  ttlSeconds?: number
}

export interface AppDeps {
  clock: Clock
  // Each board's tracker, flow and share of the store (D155); a request under
  // /api/boards/:board works on that one.
  boards: LiveBoards
  // The whole engine's: accounts, sessions, tokens, the pause.
  store: StorePort
  // Poll and limits, edited by an admin on the General page (D105).
  instance: LiveInstance
  // Which store the engine runs on, switched by an admin on the Store page (D131).
  storeSettings: StoreSettings
  // The agents rules pick from, edited by an admin on the Agents page (D107).
  agentSettings: LiveAgents
  // The board's assistant (D205); unset, the board shows none.
  assistant?: LiveAssistant
  // The settings export and import (D167).
  settingsIO?: SettingsIO
  // The repositories agents work in, edited by an admin on the Repositories page (D120).
  repos?: LiveRepos
  // Calls agents wait on a person for (D107).
  approvals: Approvals
  tokens: RunTokens
  // Unset: nobody signs in, and every request acts as an admin.
  auth?: AppAuth
  // The address people open through the proxy (S9c); its host and origin pass the checks below.
  publicUrl?: string
  // The host agents reach /agent-mcp at, when the engine is bound to one address that is not
  // loopback.
  agentHost?: string
  // The built board, served at / (S12); unset in development, where Vite serves it.
  webDir?: string
}

const SESSION_COOKIE = 'souzu_session'
// What a browser keeps a cookie for at most; the store decides when a session really ends.
const NEVER_SECONDS = 400 * 86400

const LOCAL: Account = {
  userId: 'local',
  username: '',
  displayName: '',
  access: 'admin',
  disabled: false,
  createdAt: '',
}

// A page on another site that gets the browser to reach 127.0.0.1 by DNS rebinding still
// sends its own name as the Host.
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
// A Host that is an address was typed as one: DNS rebinding needs a name to repoint, so any
// address is as safe as loopback, the rule Vite's --host goes by (D157).
const isAddress = (host: string): boolean => isIP(host.replace(/^\[(.*)\]$/, '$1')) !== 0
const hostOf = (value: string): string | undefined => {
  try {
    return new URL(value).hostname
  } catch {
    return undefined
  }
}

// Every human comment written while serving a signed-in request carries that person's name;
// the engine's own writes run outside any request and carry none.
function namingComments(tracker: TrackerPort, current: () => string | undefined): TrackerPort {
  return Object.assign(Object.create(tracker) as TrackerPort, {
    addComment: (comment: Parameters<TrackerPort['addComment']>[0]) => {
      const name = current()
      return tracker.addComment(
        comment.author === 'human' && name ? { ...comment, authorName: name } : comment,
      )
    },
  })
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

// The fields of a sprint a request may set, each a string or left out (D201).
function sprintPatch(body: unknown): SprintPatch {
  const raw = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  const patch: SprintPatch = {}
  for (const key of ['name', 'goal', 'startDate', 'endDate'] as const) {
    const value = raw[key]
    if (value === undefined || value === null) continue
    if (typeof value !== 'string') throw new InvalidInput(`${key} must be text`)
    patch[key] = value
  }
  return patch
}

function refsOf(raw: unknown): string[] {
  if (!Array.isArray(raw) || !raw.every((r) => typeof r === 'string'))
    throw new InvalidInput('refs must be a list of item refs')
  return raw as string[]
}

// Where a completed sprint's unfinished items go: backlog, an existing sprint, or a new one.
function carryOver(body: { to?: unknown; sprint?: unknown }): CarryOver {
  if (body.to === 'backlog' || body.to === 'new') return { to: body.to }
  if (body.to === 'sprint' && typeof body.sprint === 'string')
    return { to: 'sprint', sprint: body.sprint }
  throw new InvalidInput('to must be backlog, new, or sprint with the sprint id')
}

// An edit of an item or a task as its detail sends it.
interface UnitEdit {
  expectedVersion?: unknown
  title?: unknown
  body?: unknown
  // Texts beside the body, by the id of their section (D232).
  sections?: unknown
}

function sectionsOf(raw: unknown): { sections?: Record<string, string> } {
  if (raw === undefined) return {}
  if (
    typeof raw !== 'object' ||
    raw === null ||
    Array.isArray(raw) ||
    !Object.values(raw).every((v) => typeof v === 'string')
  )
    throw new InvalidInput('sections must be texts by section id')
  return { sections: raw as Record<string, string> }
}

// An object that forwards every call to whatever get answers at the moment of the call.
function forwarding<T extends object>(get: () => T): T {
  return new Proxy({} as T, {
    get: (_, key) => {
      const target = get()
      const value = target[key as keyof T]
      return typeof value === 'function'
        ? (value as (...a: unknown[]) => unknown).bind(target)
        : value
    },
    has: (_, key) => key in get(),
  })
}

export function createApp({
  clock,
  boards,
  store: wholeStore,
  instance,
  storeSettings,
  agentSettings,
  assistant,
  settingsIO,
  repos,
  approvals,
  tokens,
  auth,
  publicUrl,
  agentHost,
  webDir,
}: AppDeps): Hono<{ Variables: { actor: Account } }> {
  const signedIn = new AsyncLocalStorage<Account>()
  // The board a request under /api/boards/:board works on (D155). The handlers below name its
  // tracker, store and flow as if there were one board; they forward to this one.
  const here = new AsyncLocalStorage<BoardRuntime>()
  const board = (): BoardRuntime => {
    const runtime = here.getStore()
    if (runtime === undefined) throw new Error('not a request on a board')
    return runtime
  }
  const plainTracker = forwarding(() => board().tracker.port)
  const flow = forwarding(() => board().flow)
  const trackerSettings = forwarding(() => board().tracker)
  // A board's share of the store passes accounts, sessions and tokens through to the whole.
  const store = forwarding(() => here.getStore()?.store ?? wholeStore)
  const tracker =
    auth === undefined
      ? plainTracker
      : namingComments(plainTracker, () => signedIn.getStore()?.displayName)
  const hosts = new Set(LOOPBACK)
  const publicOrigin = publicUrl === undefined ? undefined : new URL(publicUrl)
  if (publicOrigin !== undefined) hosts.add(publicOrigin.hostname)
  const app = new Hono<{ Variables: { actor: Account } }>()
  app.onError((e, c) => {
    if (e instanceof InvalidInput) return c.json({ error: e.message }, 400)
    if (e instanceof Forbidden) return c.json({ error: e.message }, 403)
    if (e instanceof NotFound) return c.json({ error: e.message }, 404)
    // The board puts the card where it really is.
    if (e instanceof StatusConflict || e instanceof EditConflict)
      return c.json({ error: e.message, item: e.current }, 409)
    if (e instanceof SettingsConflict) return c.json({ error: e.message }, 409)
    return c.json({ error: e.message }, 500)
  })
  app.use(async (c, next) => {
    // The Node adapter builds the URL from the Host header.
    const host = hostOf(c.req.url) ?? ''
    if (
      !hosts.has(host) &&
      !isAddress(host) &&
      !(c.req.path === '/agent-mcp' && host === agentHost)
    )
      return c.json({ error: 'unexpected Host' }, 403)
    // CSRF: SameSite=Lax stops most cross-site writes; this covers the rest. A client that
    // is not a browser sends no Origin and is not who CSRF is about.
    const origin = c.req.header('Origin')
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) &&
      origin !== undefined &&
      !LOOPBACK.has(hostOf(origin) ?? '') &&
      origin !== publicOrigin?.origin &&
      // Opened by address, the page writes from that same address.
      !(isAddress(host) && origin === new URL(c.req.url).origin)
    )
      return c.json({ error: 'cross-site request' }, 403)
    return next()
  })
  app.get('/api/health', (c) => c.json({ ok: true }))

  const sessionOf = async (c: Context): Promise<Account | undefined> => {
    const token = getCookie(c, SESSION_COOKIE)
    return token === undefined ? undefined : auth?.signIns.resolve(token)
  }
  const startSession = async (c: Context, account: Account): Promise<void> => {
    if (auth === undefined) return
    setCookie(c, SESSION_COOKIE, await auth.signIns.start(account.userId), {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: auth.ttlSeconds ?? NEVER_SECONDS,
      // Only over https: some browsers drop a Secure cookie on http://localhost (D89).
      ...(publicOrigin?.protocol === 'https:' ? { secure: true } : {}),
    })
  }

  // Asking who is signed in, signing in, and the first admin are open; everything else needs
  // an account, unless a route is added to this list on purpose.
  // What a viewer still changes: their own session and password, and their tokens (D227).
  const VIEWER_OWN = new Set(['/api/auth/logout', '/api/me/password'])
  const OPEN = new Set(['/api/health', '/api/auth/state', '/api/auth/login', '/api/auth/setup'])
  app.use(async (c, next) => {
    const path = c.req.path
    if (OPEN.has(path) || path === '/agent-mcp' || !(path.startsWith('/api/') || path === '/mcp'))
      return next()
    let actor: Account | undefined = LOCAL
    if (auth !== undefined) {
      // /mcp takes the Bearer token only, never the board's cookie.
      const bearer = /^Bearer (.+)$/.exec(c.req.header('Authorization') ?? '')?.[1]
      // An assistant's turn acts as its person through a token of its own (D205), as they are
      // now: a turn can wait a day on a card, and their access may change or end meanwhile.
      const turn = bearer === undefined ? undefined : assistant?.resolveToken(bearer)
      const now = turn === undefined ? undefined : await wholeStore.getAccount(turn.userId)
      actor =
        path === '/mcp'
          ? bearer === undefined
            ? undefined
            : turn !== undefined
              ? now?.disabled === false
                ? now
                : undefined
              : await auth.signIns.resolveApiToken(bearer)
          : await sessionOf(c)
    }
    if (actor === undefined) return c.json({ error: 'sign in first' }, 401)
    c.set('actor', actor)
    // One gate for every write there is or will be; the MCP server leaves their tools out itself.
    if (
      actor.access === 'viewer' &&
      !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) &&
      path !== '/mcp' &&
      !VIEWER_OWN.has(path) &&
      !path.startsWith('/api/tokens')
    )
      throw new Forbidden('you can look at this board but not change it: ask an admin for access')
    return signedIn.run(actor, next)
  })
  app.use('/api/boards/:board/*', async (c, next) =>
    here.run(boards.get(c.var.actor, c.req.param('board')), next),
  )
  // The boards this person sees, and the Boards page's list for an admin (D155).
  app.get('/api/boards', (c) => c.json(boards.view(c.var.actor)))
  app.put('/api/boards', async (c) => {
    const body = await c.req.json<{ version?: unknown; boards?: unknown }>()
    const version = typeof body.version === 'number' ? body.version : undefined
    return c.json({ version: await boards.save(c.var.actor, version, body.boards) })
  })

  app.get('/api/auth/state', async (c) => {
    const mode = auth === undefined ? 'none' : auth.port.accounts ? 'builtin' : 'external'
    const me = auth === undefined ? LOCAL : await sessionOf(c)
    return c.json({
      mode,
      needsSetup: auth !== undefined && auth.setup.open() && (await needsSetup(store)),
      ...(me === undefined ? {} : { me }),
    })
  })
  app.post('/api/auth/login', async (c) => {
    if (auth === undefined) throw new InvalidInput('nobody signs in here')
    const body = await c.req.json<{ username?: unknown; password?: unknown }>()
    const credentials = { username: text(body.username).trim(), password: text(body.password) }
    await auth.throttle.wait(credentials.username)
    const account = await signIn({ auth: auth.port, store }, credentials)
    if (account === undefined) {
      auth.throttle.failed(credentials.username)
      return c.json({ error: 'wrong username or password' }, 401)
    }
    auth.throttle.succeeded(credentials.username)
    await startSession(c, account)
    return c.json({ me: account })
  })
  app.post('/api/auth/logout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE)
    if (token !== undefined) await auth?.signIns.end(token)
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return c.json({ ok: true })
  })
  app.post('/api/auth/setup', async (c) => {
    if (auth === undefined) throw new InvalidInput('nobody signs in here')
    const body = await c.req.json<{ token?: unknown; username?: unknown; password?: unknown }>()
    // A guessable-looking endpoint, so guesses at it are slowed like a password's.
    await auth.throttle.wait('#setup')
    if (!auth.setup.matches(text(body.token).trim())) {
      auth.throttle.failed('#setup')
      return c.json({ error: 'that is not the setup token' }, 401)
    }
    auth.throttle.succeeded('#setup')
    if (auth.port.accounts !== undefined) assertPassword(text(body.password))
    const admin = await setUpFirstAdmin(
      { auth: auth.port, store },
      { username: text(body.username), password: text(body.password) },
    )
    if (admin === undefined) return c.json({ error: 'wrong username or password' }, 401)
    await startSession(c, admin)
    auth.setup.close()
    return c.json({ me: admin })
  })
  app.put('/api/me/password', async (c) => {
    if (auth === undefined) throw new InvalidInput('nobody signs in here')
    const body = await c.req.json<{ current?: unknown; next?: unknown }>()
    await changeOwnPassword(auth.port, c.var.actor, text(body.current), text(body.next))
    return c.json({ ok: true })
  })
  app.get('/api/accounts', async (c) => c.json(await listAccounts(store, c.var.actor)))
  app.post('/api/accounts', async (c) => {
    if (auth === undefined) throw new InvalidInput('nobody signs in here')
    const body = await c.req.json<{ username?: unknown; password?: unknown; access?: unknown }>()
    const access = body.access ?? 'member'
    if (!ACCESS_LEVELS.includes(access as Access))
      throw new InvalidInput(`access is one of ${ACCESS_LEVELS.join(', ')}`)
    const account = await createAccount(auth.port, c.var.actor, {
      username: text(body.username),
      displayName: text(body.username),
      password: text(body.password),
      access: access as Access,
    })
    return c.json(account, 201)
  })
  // From an outside system, by username: one per line when pasted from a list.
  app.post('/api/accounts/batch', async (c) => {
    if (auth === undefined) throw new InvalidInput('nobody signs in here')
    const body = await c.req.json<{ usernames?: unknown; access?: unknown }>()
    const access = body.access ?? 'member'
    if (!ACCESS_LEVELS.includes(access as Access))
      throw new InvalidInput(`access is one of ${ACCESS_LEVELS.join(', ')}`)
    const usernames = Array.isArray(body.usernames) ? body.usernames.map(text) : []
    return c.json(
      await addAccounts({ auth: auth.port, store }, c.var.actor, usernames, access as Access),
      201,
    )
  })
  app.delete('/api/accounts/:id', async (c) => {
    await deleteAccount(store, c.var.actor, c.req.param('id'))
    return c.json({ ok: true })
  })
  app.patch('/api/accounts/:id', async (c) => {
    const body = await c.req.json<{ access?: unknown; disabled?: unknown }>()
    const id = c.req.param('id')
    let account: Account | undefined
    if (body.access !== undefined) {
      if (!ACCESS_LEVELS.includes(body.access as Access))
        throw new InvalidInput(`access is one of ${ACCESS_LEVELS.join(', ')}`)
      account = await setAccess(store, c.var.actor, id, body.access as Access)
    }
    if (typeof body.disabled === 'boolean')
      account = await setDisabled(store, c.var.actor, id, body.disabled)
    if (account === undefined) throw new InvalidInput('change access or disabled')
    return c.json(account)
  })
  app.put('/api/accounts/:id/password', async (c) => {
    if (auth === undefined) throw new InvalidInput('nobody signs in here')
    const body = await c.req.json<{ password?: unknown }>()
    await resetPassword(
      { auth: auth.port, store },
      c.var.actor,
      c.req.param('id'),
      text(body.password),
    )
    return c.json({ ok: true })
  })
  // Personal API tokens for /mcp: each person sees and revokes only their own.
  app.get('/api/tokens', async (c) => c.json(await store.apiTokensOf(c.var.actor.userId)))
  app.post('/api/tokens', async (c) => {
    if (auth === undefined) throw new InvalidInput('nobody signs in here: /mcp needs no token')
    const body = await c.req.json<{ name?: unknown; expiresAt?: unknown }>()
    const { token, apiToken } = await auth.signIns.issueApiToken(
      c.var.actor.userId,
      text(body.name),
      typeof body.expiresAt === 'string' && body.expiresAt !== '' ? body.expiresAt : undefined,
    )
    return c.json({ ...apiToken, token }, 201)
  })
  app.delete('/api/tokens/:id', async (c) => {
    const id = c.req.param('id')
    if (!(await store.apiTokensOf(c.var.actor.userId)).some((t) => t.id === id))
      throw new NotFound(`you have no token ${id}`)
    await store.deleteApiToken(id)
    return c.json({ ok: true })
  })
  // The settings page (D91); the user MCP has it as get_flow and update_flow (D213).
  app.get('/api/boards/:board/flow', async (c) => {
    assertEditsFlow(c.var.actor)
    return c.json({
      ...flow.saved(),
      agents: flow.context.agents,
      defaultMaxAttempts: flow.context.defaultMaxAttempts,
      templates: TEMPLATES,
      trackerStatuses: await trackerStatuses(tracker),
      // Whether the stations can be pushed to the tracker's own statuses (D135).
      canPush: tracker.pushStatuses !== undefined,
    })
  })
  // With the flow's rights (D91), for every way in.
  const checkFlow = (actor: Account) => {
    assertEditsFlow(actor)
    return trackerChecks(plainTracker, trackerSettings.current().plugin, flow)
  }
  // What the start prints about the saved flow against the tracker (D95), for the page where
  // it is put right. Jira reads every board's configuration, so the page asks for it on its
  // own rather than on every poll (D142).
  app.get('/api/boards/:board/flow/check', async (c) =>
    c.json({ findings: await checkFlow(c.var.actor) }),
  )
  // Changes the tracker's workflow, someone else's system: an admin's, after a preview (D135).
  app.post('/api/boards/:board/flow/push', async (c) => {
    assertEditsInstance(c.var.actor)
    const body = await c.req.json<{
      stations?: unknown
      tasks?: unknown
      entry?: unknown
      done?: unknown
      preview?: unknown
    }>()
    if (!Array.isArray(body.stations) || typeof body.entry !== 'string')
      throw new InvalidInput('stations and entry are required')
    if (body.tasks !== undefined && !Array.isArray(body.tasks))
      throw new InvalidInput('tasks must be a list')
    const named = (s: unknown) => {
      const o = (s ?? {}) as Record<string, unknown>
      if (typeof o['id'] !== 'string' || typeof o['name'] !== 'string')
        throw new InvalidInput('each station and task status needs an id and a name')
      return {
        id: o['id'],
        name: o['name'],
        ...(typeof o['key'] === 'string' && o['key'] !== '' ? { key: o['key'] } : {}),
      }
    }
    const stations = body.stations.map(named)
    const tasks = (body.tasks ?? []).map(named)
    return c.json(
      await pushStatuses(
        tracker,
        {
          stations,
          tasks,
          entry: body.entry,
          ...(typeof body.done === 'string' ? { done: body.done } : {}),
        },
        body.preview !== false,
      ),
    )
  })
  // Taking parts of another board's flow (D155): what differs from the flow in the form here,
  // then the form with the picked parts in it. Nothing is saved: the page saves as always.
  const otherFlow = async (c: Context<{ Variables: { actor: Account } }>) => {
    assertEditsFlow(c.var.actor)
    const body = await c.req.json<{ from?: unknown; flow?: unknown; picks?: unknown }>()
    if (typeof body.from !== 'string') throw new InvalidInput('from must be a board id')
    if (body.from === board().board.id) throw new InvalidInput('pick another board')
    return { body, from: boards.get(c.var.actor, body.from).flow.saved().flow }
  }
  app.post('/api/boards/:board/flow/compare', async (c) => {
    const { body, from } = await otherFlow(c)
    return c.json({ picks: flowPicks(body.flow, from) })
  })
  app.post('/api/boards/:board/flow/apply', async (c) => {
    const { body, from } = await otherFlow(c)
    if (!Array.isArray(body.picks) || !body.picks.every((p) => typeof p === 'string'))
      throw new InvalidInput('picks must be a list of what to take')
    return c.json({ flow: applyPicks(body.flow, from, body.picks as string[]) })
  })
  // Newest first, each with what it changed from the one before it; the first save is set
  // against the default it replaced (W4b).
  const flowVersions = async (actor: Account) => {
    assertEditsFlow(actor)
    const history = await store.settingsHistory('flow')
    return history.map(({ value, ...v }, i) => ({
      ...v,
      flow: value,
      changes: describeChanges(history[i + 1]?.value ?? DEFAULT_FLOW, value),
    }))
  }
  app.get('/api/boards/:board/flow/history', async (c) =>
    c.json({ versions: await flowVersions(c.var.actor) }),
  )
  app.put('/api/boards/:board/flow', async (c) => {
    assertEditsFlow(c.var.actor)
    const body = await c.req.json<{ version?: unknown; flow?: unknown }>()
    const version = typeof body.version === 'number' ? body.version : undefined
    const saved = await flow.save(
      { tracker: trackerSettings.every, store },
      c.var.actor,
      version,
      body.flow,
    )
    return c.json({ version: saved.version })
  })
  // The General page (D105): what the instance runs on, for an admin only.
  app.get('/api/instance', async (c) => {
    assertEditsInstance(c.var.actor)
    const { version } = instance.saved()
    const { pollSeconds, limits } = instance.current()
    return c.json({
      ...(version === undefined ? {} : { version }),
      instance: { poll: { intervalSeconds: pollSeconds }, limits },
    })
  })
  const saveGeneral = async (actor: Account, version: number | undefined, raw: unknown) => {
    await instance.save(store, actor, version, raw)
    const { defaultMaxAttempts } = instance.current().limits
    // A rule that sets no attempts takes the instance's.
    for (const { flow } of boards.all())
      if (defaultMaxAttempts !== flow.context.defaultMaxAttempts)
        flow.rebase({ ...flow.context, defaultMaxAttempts })
    return instance.saved().version
  }
  app.put('/api/instance', async (c) => {
    const body = await c.req.json<{ version?: unknown; instance?: unknown }>()
    const version = typeof body.version === 'number' ? body.version : undefined
    return c.json({ version: await saveGeneral(c.var.actor, version, body.instance) })
  })
  // The Tracker page (D105): which tracker and its options, for an admin only. A secret is
  // never sent back, only whether it is set (D106).
  app.get('/api/boards/:board/tracker', async (c) => {
    assertEditsInstance(c.var.actor)
    return c.json(await trackerSettings.view())
  })
  app.get('/api/boards/:board/tracker/plugins', (c) => {
    assertEditsInstance(c.var.actor)
    return c.json(trackerSettings.plugins())
  })
  app.get('/api/boards/:board/tracker/form', async (c) => {
    assertEditsInstance(c.var.actor)
    return c.json(await trackerSettings.form(c.req.query('plugin') ?? ''))
  })
  app.post('/api/boards/:board/tracker/choices', async (c) => {
    const body = await c.req.json<{ plugin?: unknown; options?: unknown }>()
    const plugin = typeof body.plugin === 'string' ? body.plugin : ''
    return c.json(await trackerSettings.choices(c.var.actor, plugin, body.options))
  })
  app.put('/api/boards/:board/tracker', async (c) => {
    const body = await c.req.json<{
      version?: unknown
      plugin?: unknown
      options?: unknown
    }>()
    const version = typeof body.version === 'number' ? body.version : undefined
    return c.json({
      version: await trackerSettings.save(c.var.actor, version, body.plugin, body.options),
      // What the match by name left (D224), and whether agents wait for a look at it.
      unmatched: flow.unmatched,
      paused: await store.isPaused(),
    })
  })
  // The Planning page (D237): sprints, estimates and acceptance criteria, for an admin only.
  app.get('/api/boards/:board/planning', async (c) => {
    assertEditsInstance(c.var.actor)
    return c.json(await trackerSettings.planning())
  })
  app.put('/api/boards/:board/planning', async (c) => {
    const { version, sprintWeeks, acceptanceCriteria, estimates } = await c.req.json<{
      version?: unknown
      sprintWeeks?: unknown
      acceptanceCriteria?: unknown
      estimates?: unknown
    }>()
    return c.json({
      version: await trackerSettings.savePlanning(
        c.var.actor,
        typeof version === 'number' ? version : undefined,
        { sprintWeeks, acceptanceCriteria, estimates },
      ),
    })
  })
  // The Store page (D131): which store the engine runs on, for an admin only. Saving brings the
  // engine back up on the store picked; a secret is never sent back.
  app.get('/api/store', async (c) => c.json(await storeSettings.view(c.var.actor)))
  app.get('/api/store/plugins', (c) => c.json(storeSettings.plugins(c.var.actor)))
  app.get('/api/store/form', async (c) =>
    c.json(await storeSettings.form(c.var.actor, c.req.query('plugin') ?? '')),
  )
  app.put('/api/store', async (c) => {
    const body = await c.req.json<{ plugin?: unknown; options?: unknown }>()
    return c.json(await storeSettings.save(c.var.actor, body.plugin, body.options))
  })
  // The settings export (D167), for an admin only: it overwrites the agents and trackers.
  const io = (actor: Account): SettingsIO => {
    assertEditsInstance(actor)
    if (settingsIO === undefined) throw new InvalidInput('this engine takes no settings import')
    return settingsIO
  }
  app.get('/api/settings/export/parts', async (c) =>
    c.json({ parts: await io(c.var.actor).exportParts() }),
  )
  app.get('/api/settings/export', async (c) => {
    const file = await io(c.var.actor).export(c.req.queries('pick'))
    c.header('Content-Disposition', 'attachment; filename="souzu-settings.json"')
    return c.json(file)
  })
  app.post('/api/settings/import/preview', async (c) => {
    const body = await c.req.json<{ file?: unknown }>()
    return c.json(await io(c.var.actor).preview(body.file))
  })
  app.post('/api/settings/import', async (c) => {
    const body = await c.req.json<{
      file?: unknown
      picks?: unknown
      secrets?: unknown
      into?: unknown
    }>()
    const picks = body.picks
    if (!Array.isArray(picks) || !picks.every((p) => typeof p === 'string'))
      throw new InvalidInput('picks must list the parts to import')
    const given = body.secrets ?? {}
    if (
      given === null ||
      typeof given !== 'object' ||
      !Object.values(given).every((v) => typeof v === 'string')
    )
      throw new InvalidInput('secrets must map each secret to its value')
    const into = body.into ?? {}
    if (
      into === null ||
      typeof into !== 'object' ||
      !Object.values(into).every((v) => typeof v === 'string')
    )
      throw new InvalidInput('into must map boards in the file to boards here')
    return c.json(
      await io(c.var.actor).apply(
        c.var.actor,
        body.file,
        picks as string[],
        given as Record<string, string>,
        into as Record<string, string>,
      ),
    )
  })
  // The assistant (D205): its settings for an admin, and each person's own conversation.
  app.get('/api/assistant', async (c) => {
    assertEditsInstance(c.var.actor)
    return c.json(await assistant?.view(c.var.actor))
  })
  app.put('/api/assistant', async (c) => {
    if (assistant === undefined) throw new NotFound('no assistant here')
    const body = await c.req.json<{ version?: unknown; settings?: unknown }>()
    const version = typeof body.version === 'number' ? body.version : undefined
    return c.json({ version: await assistant.save(c.var.actor, version, body.settings) })
  })
  app.get('/api/assistant/chat', (c) =>
    c.json(
      assistant?.chat(c.var.actor) ?? {
        messages: [],
        busy: false,
        unavailable: 'No assistant here.',
      },
    ),
  )
  // The person's answer to a call the assistant waits on (D213).
  app.post('/api/assistant/chat/answer', async (c) => {
    if (assistant === undefined) throw new NotFound('no assistant here')
    const body = await c.req.json<{ id?: unknown; confirm?: unknown }>()
    if (typeof body.id !== 'string' || typeof body.confirm !== 'boolean')
      throw new InvalidInput('id and confirm are required')
    assistant.answer(c.var.actor, body.id, body.confirm)
    return c.json({ ok: true })
  })
  app.delete('/api/assistant/chat', (c) => {
    assistant?.reset(c.var.actor)
    return c.json({})
  })
  // One turn, its reply streamed as it comes: tools called, text, then done.
  app.post('/api/assistant/chat', async (c) => {
    if (assistant === undefined) throw new NotFound('no assistant here')
    const body = await c.req.json<{ board?: unknown; message?: unknown }>()
    if (typeof body.board !== 'string' || typeof body.message !== 'string')
      throw new InvalidInput('board and message are required')
    const actor = c.var.actor
    // Only a board this person sees.
    const id = boards.get(actor, body.board).board.id
    const updates: ChatUpdate[] = []
    let wake = (): void => {}
    assistant.send(actor, id, body.message, (u) => {
      updates.push(u)
      wake()
    })
    return streamSSE(c, async (stream) => {
      // The page went away: the turn ends, what was said so far stays.
      stream.onAbort(() => assistant.stop(actor))
      for (;;) {
        while (updates.length === 0) await new Promise<void>((r) => (wake = r))
        const u = updates.shift()
        if (u === undefined) continue
        await stream.writeSSE({ data: JSON.stringify(u) })
        if (u.type === 'done') return
      }
    })
  })

  // The Agents page (D107): which agents rules pick from, for an admin only. A secret is never
  // sent back, only whether it is set (D106).
  app.get('/api/agents', async (c) => {
    assertEditsInstance(c.var.actor)
    return c.json(await agentSettings.view())
  })
  app.get('/api/agents/form', async (c) => {
    assertEditsInstance(c.var.actor)
    return c.json(await agentSettings.form(c.req.query('plugin') ?? ''))
  })
  // For the prompt box on the Workflow page, so with the flow's rights, not the agents' (D126).
  app.get('/api/agents/skills', (c) => {
    assertEditsFlow(c.var.actor)
    return c.json(agentSettings.skills())
  })
  // What a rule on the agent may set over its own, for the Workflow page, so with the flow's
  // rights (D195). model: the rule's, for the levels that model takes.
  app.get('/api/agents/:name/overrides', async (c) => {
    const model = c.req.query('model')
    return c.json(
      await agentSettings.overrides(
        c.var.actor,
        c.req.param('name'),
        model === undefined || model === '' ? undefined : model,
      ),
    )
  })
  app.post('/api/agents/choices', async (c) => {
    const body = await c.req.json<{ plugin?: unknown; options?: unknown }>()
    const plugin = typeof body.plugin === 'string' ? body.plugin : ''
    return c.json(await agentSettings.choices(c.var.actor, plugin, body.options))
  })
  // Each agent's CLI probed, which may take a while, so the page asks for it on its own.
  app.get('/api/agents/check', async (c) => c.json(await checkAgents(agentSettings, c.var.actor)))
  // The Repositories page (D120), for an admin only. A deploy key is never sent back, only
  // whether there is one.
  app.get('/api/repos', (c) => c.json(reposView(repos, c.var.actor)))
  app.put('/api/repos', async (c) => {
    if (repos === undefined) throw new InvalidInput('this engine keeps no repositories')
    const body = await c.req.json<{ version?: unknown; keys?: unknown; repos?: unknown }>()
    const version = typeof body.version === 'number' ? body.version : undefined
    // Answered once every repository is fetched, so the page shows which one is not reachable.
    await repos.save(c.var.actor, version, { keys: body.keys, repos: body.repos })
    return c.json(repos.view())
  })
  app.post('/api/repos/fetch', async (c) => c.json(await fetchRepos(repos, c.var.actor)))
  // A row the page asks to open, e.g. a marketplace under Plugins: null when it is an ordinary
  // one (D118).
  app.post('/api/agents/expand', async (c) => {
    const body = await c.req.json<{ plugin?: unknown; key?: unknown; value?: unknown }>()
    const rows = await agentSettings.expand(
      c.var.actor,
      text(body.plugin),
      text(body.key),
      text(body.value).trim(),
    )
    return c.json({ rows: rows ?? null })
  })
  // Fetches an agent's plugins again now instead of at the next hourly look (D118).
  app.post('/api/agents/:name/plugins/update', async (c) => {
    const body = await c.req.json<{ source?: unknown }>().catch(() => ({}) as { source?: unknown })
    const source = typeof body.source === 'string' ? body.source : undefined
    return c.json({
      fetched: await agentSettings.updatePlugins(c.var.actor, c.req.param('name'), source),
    })
  })
  app.put('/api/agents', async (c) => {
    const body = await c.req.json<{ version?: unknown; agents?: unknown }>()
    const version = typeof body.version === 'number' ? body.version : undefined
    const saved = await agentSettings.save(c.var.actor, version, body.agents)
    // Checked before answering, so the page shows what is wrong with what was just saved.
    return c.json({ version: saved, ...(await checkAgents(agentSettings, c.var.actor)) })
  })
  // Cards from a Jira export (D229): a plan to look over first, then the same file with what was
  // picked.
  app.post('/api/boards/:board/import/jira/plan', async (c) => {
    const { csv } = await c.req.json<{ csv?: unknown }>()
    return c.json(
      await planJiraImport({ tracker, store }, flow.current().workflow, c.var.actor, text(csv)),
    )
  })
  app.post('/api/boards/:board/import/jira', async (c) => {
    const body = await c.req.json<Partial<Record<keyof JiraImportChoices, unknown>>>()
    const picks = (v: unknown): Record<string, string> =>
      Object.fromEntries(
        Object.entries((v ?? {}) as Record<string, unknown>).map(([k, to]) => [k, text(to)]),
      )
    return c.json(
      await importJira({ tracker, store }, flow.current(), c.var.actor, {
        csv: text(body.csv),
        types: picks(body.types),
        statuses: picks(body.statuses),
        fields: Array.isArray(body.fields) ? body.fields.map(text) : [],
        to: body.to === 'backlog' ? 'backlog' : 'board',
      }),
    )
  })
  // What an item on this board can be estimated at; none when it does not estimate (D236).
  const steps = async () =>
    (await takesEstimates(tracker)) ? estimateSteps(trackerSettings.current().estimates) : []
  app.get('/api/boards/:board/board', async (c) => {
    const { workflow, rules, holdLabel } = flow.current()
    const board = await listBoard(
      tracker,
      store,
      workflow,
      flow.statuses.mapped('task'),
      rules,
      holdLabel,
      clock.now(),
      // ?person=<id> for each person picked, ?unassigned=1 for the ones nobody has (D144).
      c.req.query('person') === undefined && c.req.query('unassigned') === undefined
        ? undefined
        : { people: c.req.queries('person') ?? [], unassigned: c.req.query('unassigned') === '1' },
    )
    return c.json({
      ...board,
      // Its items came from a source: a move to done asks what to leave on the issue (D158).
      sourced: trackerSettings.sourced(),
      estimates: await steps(),
      unmatched: flow.unmatched,
      // Whether cards can come in from a Jira export (D229).
      imports: tracker.takesRefs === true,
      approvals: approvals.pending(c.req.param('board')),
      blockedAgents: [...agentSettings.blocked()],
    })
  })
  // A call an agent waits on (D107): anyone who moves items answers it; allowing it for good
  // changes the agent, which is an admin's.
  app.post('/api/approvals/:id', async (c) => {
    const body = await c.req.json<{ decision?: unknown }>()
    if (body.decision !== 'allow' && body.decision !== 'allow-always' && body.decision !== 'deny')
      throw new InvalidInput('decision must be allow, allow-always or deny')
    const actor = c.var.actor
    const sees = (id: string) => boards.visible(actor).some((r) => r.board.id === id)
    return c.json(await approvals.answer(actor, c.req.param('id'), body.decision as Decision, sees))
  })
  app.post('/api/boards/:board/items', async (c) => {
    const body = await c.req.json<{ title?: unknown; body?: unknown; backlog?: unknown }>()
    const item = await createItem(tracker, flow.current().workflow.roles.entry, {
      title: typeof body.title === 'string' ? body.title : '',
      body: typeof body.body === 'string' ? body.body : '',
      backlog: body.backlog === true,
    })
    return c.json(item, 201)
  })
  app.get('/api/boards/:board/items/:ref/closing', async (c) => {
    const draft = await trackerSettings.closingDraft(c.req.param('ref'))
    if (draft === undefined) throw new NotFound(`${c.req.param('ref')} came from no issue`)
    return c.json(draft)
  })
  app.post('/api/boards/:board/items/:ref/transition', async (c) => {
    const body = await c.req.json<{ from?: unknown; to?: unknown; closing?: unknown }>()
    if (typeof body.from !== 'string' || typeof body.to !== 'string')
      throw new InvalidInput('from and to are required')
    await trackerSettings.chooseClosing(
      c.req.param('ref'),
      body.to,
      typeof body.closing === 'string' ? body.closing : undefined,
    )
    return c.json(
      await moveItem({ tracker, store, clock }, flow.current().workflow, {
        ref: c.req.param('ref'),
        from: body.from,
        to: body.to,
      }),
    )
  })
  // When it entered its statuses, corrected (D223): each by the time it has now.
  app.patch('/api/boards/:board/items/:ref/status-history', async (c) => {
    const body = await c.req.json<{ edits?: unknown }>()
    const edits = Array.isArray(body.edits) ? (body.edits as Partial<StatusTimeEdit>[]) : []
    return c.json(
      await correctStatusTimes(
        { tracker, store, clock },
        flow.current().workflow,
        c.req.param('ref'),
        edits.map((e) => {
          if (typeof e.status !== 'string' || typeof e.was !== 'string' || typeof e.at !== 'string')
            throw new InvalidInput('each edit needs status, was and at')
          return { status: e.status, was: e.was, at: e.at }
        }),
      ),
    )
  })
  app.post('/api/boards/:board/items/:ref/rank', async (c) => {
    const body = await c.req.json<{ before?: unknown; after?: unknown }>()
    const ref = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
    await rankItem(tracker, {
      ref: c.req.param('ref'),
      before: ref(body.before),
      after: ref(body.after),
    })
    return c.json({ ok: true })
  })
  app.post('/api/boards/:board/items/:ref/answer', async (c) => {
    const body = await c.req.json<{ from?: unknown; answer?: unknown }>()
    if (typeof body.from !== 'string') throw new InvalidInput('from is required')
    return c.json(
      await answerItem(tracker, store, flow.current(), {
        ref: c.req.param('ref'),
        from: body.from,
        answer: typeof body.answer === 'string' ? body.answer : '',
      }),
    )
  })
  // Sprints and the backlog (D201): the Backlog page, and the board's Complete.
  // weeks: how long the start offers a sprint to run, the Planning page's on a local board.
  app.get('/api/boards/:board/sprints', async (c) =>
    c.json({
      ...(await listSprints(tracker, flow.current().workflow)),
      weeks: trackerSettings.current().sprintWeeks ?? 2,
    }),
  )
  // The days a sprint is offered (D234): begun on `from`, or right after the last one's `after`.
  app.get('/api/boards/:board/sprints/days', async (c) => {
    const from = c.req.query('from')
    const day = from ?? c.req.query('after') ?? ''
    if (!isDay(day)) throw new InvalidInput('from or after is a day, as 2026-12-31')
    const weeks = trackerSettings.current().sprintWeeks ?? 2
    const holidays = await holidaysOf(store)
    return c.json((from === undefined ? sprintDaysAfter : sprintDays)(day, weeks, holidays))
  })
  // Turns the tracker's own backlog on for a board with neither sprints nor one (D214).
  app.post('/api/boards/:board/backlog/enable', async (c) => {
    await enableBacklog(tracker, c.var.actor)
    return c.json({ ok: true })
  })
  app.post('/api/boards/:board/sprints', async (c) =>
    c.json(await createSprint(tracker, c.var.actor, sprintPatch(await c.req.json())), 201),
  )
  app.patch('/api/boards/:board/sprints/:id', async (c) =>
    c.json(
      await updateSprint(tracker, c.var.actor, c.req.param('id'), sprintPatch(await c.req.json())),
    ),
  )
  app.post('/api/boards/:board/sprints/:id/start', async (c) => {
    const { startDate, endDate } = sprintPatch(await c.req.json().catch(() => ({})))
    return c.json(
      await startSprint(
        { tracker, store, clock },
        c.var.actor,
        c.req.param('id'),
        trackerSettings.current().sprintWeeks ?? 2,
        { startDate, endDate },
      ),
    )
  })
  app.post('/api/boards/:board/sprints/:id/complete', async (c) => {
    const body = await c.req.json<{ to?: unknown; sprint?: unknown }>()
    return c.json(
      await completeSprint(
        { tracker, store },
        flow.current().workflow,
        c.var.actor,
        c.req.param('id'),
        carryOver(body),
      ),
    )
  })
  // The Done page (D203): closed sprints, or the items in done on a board without sprints; a
  // closed sprint's finished items one at a time.
  app.get('/api/boards/:board/completed', async (c) =>
    c.json(await listCompleted(tracker, flow.current().workflow)),
  )
  app.get('/api/boards/:board/completed/:sprint', async (c) =>
    c.json(await completedIn(tracker, flow.current().workflow, c.req.param('sprint'))),
  )
  // The board's numbers over the last weeks (D231).
  app.get('/api/boards/:board/statistics', async (c) => {
    const { workflow, rules } = flow.current()
    return c.json(await readStatistics({ tracker, store }, workflow, rules, clock.now()))
  })
  // One sprint of them, card by card (D235).
  app.get('/api/boards/:board/statistics/sprints/:sprint', async (c) =>
    c.json(
      await readSprintStatistics(
        { tracker, store },
        flow.current().workflow,
        c.req.param('sprint'),
        clock.now(),
      ),
    ),
  )
  app.get('/api/boards/:board/statistics/done/:week', async (c) =>
    c.json(
      await doneInWeek(
        { tracker, store },
        flow.current().workflow,
        c.req.param('week'),
        clock.now(),
      ),
    ),
  )
  // Archived items (D203): off every list until restored.
  app.get('/api/boards/:board/archived', async (c) => c.json(await listArchived(tracker)))
  app.post('/api/boards/:board/archived', async (c) => {
    const body = await c.req.json<{ refs?: unknown }>()
    return c.json(await archiveItems({ tracker, store }, refsOf(body.refs)))
  })
  app.post('/api/boards/:board/archived/restore', async (c) => {
    const body = await c.req.json<{ refs?: unknown }>()
    await restoreItems(tracker, refsOf(body.refs))
    return c.json({ ok: true })
  })
  app.post('/api/boards/:board/sprints/move', async (c) => {
    const body = await c.req.json<{ refs?: unknown; sprint?: unknown }>()
    if (!Array.isArray(body.refs) || !body.refs.every((r) => typeof r === 'string'))
      throw new InvalidInput('refs must be a list of item refs')
    if (body.sprint !== undefined && body.sprint !== null && typeof body.sprint !== 'string')
      throw new InvalidInput('sprint must be a sprint id, or null for the backlog')
    return c.json(
      await moveToSprint(
        { tracker, store },
        body.refs as string[],
        typeof body.sprint === 'string' ? body.sprint : undefined,
      ),
    )
  })
  // Leaves what is in done off the board, or with show brings it all back (D150).
  app.post('/api/boards/:board/board/clear-done', async (c) => {
    const body = await c.req.json<{ show?: unknown }>().catch(() => ({}) as { show?: unknown })
    return c.json(
      await clearDone({ tracker, store }, flow.current().workflow, c.var.actor, body.show === true),
    )
  })
  app.post('/api/engine/pause', async (c) => {
    const body = await c.req.json<{ kill?: unknown }>().catch(() => ({}) as { kill?: unknown })
    return c.json({ stopped: await pauseEngine(store, body.kill === true) })
  })
  app.post('/api/engine/resume', async (c) => {
    await resumeEngine(store)
    return c.json({ ok: true })
  })
  app.post('/api/boards/:board/items/:ref/stop', async (c) =>
    c.json(await stopRun({ tracker, store }, flow.current().holdLabel, c.req.param('ref'))),
  )
  // A task a dispatch rule runs: only its Run ends, and the task becomes manual (D102).
  app.post('/api/boards/:board/tasks/:ref/stop', async (c) =>
    c.json(await stopRun({ tracker, store }, flow.current().holdLabel, c.req.param('ref'))),
  )
  app.put('/api/boards/:board/items/:ref/hold', async (c) =>
    c.json(await holdItem({ tracker, store }, flow.current().holdLabel, c.req.param('ref'))),
  )
  app.delete('/api/boards/:board/items/:ref/hold', async (c) =>
    c.json(await releaseItem(tracker, flow.current().holdLabel, c.req.param('ref'))),
  )
  app.delete('/api/boards/:board/items/:ref', async (c) => {
    await deleteItem({ tracker, store }, c.req.param('ref'))
    return c.json({ ok: true })
  })
  // Which comments the person reading may delete, so the board offers it only on those.
  const marked = <T extends { comments: Comment[] }>(detail: T, by: string) => ({
    ...detail,
    comments: detail.comments.map((comment) => ({ ...comment, mine: isOwnComment(comment, by) })),
  })
  app.get('/api/boards/:board/items/:ref', async (c) =>
    c.json(
      marked(
        await getItem(tracker, store, c.req.param('ref'), flow.current().rules),
        c.var.actor.displayName,
      ),
    ),
  )
  app.patch('/api/boards/:board/items/:ref', async (c) => {
    const body = await c.req.json<UnitEdit>()
    if (typeof body.expectedVersion !== 'string')
      throw new InvalidInput('expectedVersion is required')
    return c.json(
      await updateItem(tracker, {
        ref: c.req.param('ref'),
        expectedVersion: body.expectedVersion,
        ...(typeof body.title === 'string' ? { title: body.title } : {}),
        ...(typeof body.body === 'string' ? { body: body.body } : {}),
        ...sectionsOf(body.sections),
      }),
    )
  })
  app.put('/api/boards/:board/items/:ref/assignee', async (c) => {
    const body = await c.req.json<{ assignee?: unknown }>()
    if (body.assignee !== null && typeof body.assignee !== 'string')
      throw new InvalidInput('assignee must be an id or null')
    return c.json(await assignItem(tracker, c.req.param('ref'), body.assignee ?? undefined))
  })
  app.get('/api/boards/:board/people', async (c) => c.json((await tracker.people?.()) ?? []))
  app.put('/api/boards/:board/items/:ref/due', async (c) => {
    const { dueDate } = await c.req.json<{ dueDate?: unknown }>()
    if (dueDate !== null && typeof dueDate !== 'string')
      throw new InvalidInput('dueDate must be a day or null')
    return c.json(await setDueDate(tracker, c.req.param('ref'), dueDate ?? undefined))
  })
  app.put('/api/boards/:board/items/:ref/estimate', async (c) => {
    const { estimate } = await c.req.json<{ estimate?: unknown }>()
    if (estimate !== null && typeof estimate !== 'number' && typeof estimate !== 'string')
      throw new InvalidInput('estimate must be a number, a name on the scale, or null')
    return c.json(
      await setEstimate(tracker, await steps(), c.req.param('ref'), estimate ?? undefined),
    )
  })
  // Empty when the tracker has no epics, as people is with no assignees (D184), each with its
  // tag and category on the roadmap, for narrowing the board by them (D220). makes: the
  // person can add one here, which only souzu's own epics take (D207).
  app.get('/api/boards/:board/epics', async (c) =>
    c.json({
      ...(await placedEpics(tracker, store)),
      makes: tracker.createEpic !== undefined && plansWork(c.var.actor),
    }),
  )
  const epicTitle = async (c: { req: { json: <T>() => Promise<T> } }): Promise<string> => {
    const body = await c.req.json<{ title?: unknown }>()
    if (typeof body.title !== 'string') throw new InvalidInput("title is the epic's name")
    return body.title
  }
  app.post('/api/boards/:board/epics', async (c) =>
    c.json(await createEpic(tracker, c.var.actor, await epicTitle(c)), 201),
  )
  app.patch('/api/boards/:board/epics/:ref', async (c) =>
    c.json(await renameEpic(tracker, c.var.actor, c.req.param('ref'), await epicTitle(c))),
  )
  // The roadmap (D206, D208): anyone reads it; edits says whether this person changes it, and
  // makesEpics whether epics are made here, as souzu's own are (D207).
  app.get('/api/boards/:board/roadmap', async (c) => {
    const edits = plansWork(c.var.actor)
    return c.json({
      ...(await readRoadmap(tracker, store)),
      edits,
      makesEpics: edits && tracker.createEpic !== undefined,
    })
  })
  // Apart from the roadmap, which is drawn without waiting for it (D221).
  app.get('/api/boards/:board/roadmap/progress', async (c) =>
    c.json(await epicProgress(tracker, flow.current().workflow)),
  )
  app.get('/api/boards/:board/roadmap/epics/:ref/items', async (c) =>
    c.json(await epicItems(tracker, flow.current().workflow, c.req.param('ref'))),
  )
  app.put('/api/boards/:board/roadmap/settings', async (c) => {
    const body = await c.req.json<{ version?: unknown; settings?: unknown }>()
    if (body.version !== undefined && typeof body.version !== 'number')
      throw new InvalidInput('version is the number the settings were read at')
    return c.json({
      version: await saveRoadmapSettings(
        { tracker, store },
        c.var.actor,
        body.version,
        body.settings,
      ),
    })
  })
  const named = async (c: { req: { json: <T>() => Promise<T> } }): Promise<string> => {
    const body = await c.req.json<{ name?: unknown }>()
    if (typeof body.name !== 'string') throw new InvalidInput("name is the category's name")
    return body.name
  }
  app.post('/api/boards/:board/roadmap/categories', async (c) =>
    c.json(await createCategory({ tracker, store }, c.var.actor, await named(c)), 201),
  )
  // A new name, a new place among the categories (0 is first), or both.
  app.patch('/api/boards/:board/roadmap/categories/:id', async (c) => {
    const body = await c.req.json<{ name?: unknown; position?: unknown }>()
    const id = c.req.param('id')
    if (body.name === undefined && body.position === undefined)
      throw new InvalidInput('give a name, a position or both')
    if (body.name !== undefined && typeof body.name !== 'string')
      throw new InvalidInput("name is the category's name")
    if (body.position !== undefined && typeof body.position !== 'number')
      throw new InvalidInput('position is a number')
    const renamed =
      body.name === undefined
        ? undefined
        : await renameCategory({ tracker, store }, c.var.actor, id, body.name)
    const moved =
      body.position === undefined
        ? undefined
        : await moveCategory(store, c.var.actor, id, body.position)
    return c.json(renamed ?? moved?.find((x) => x.id === id))
  })
  app.delete('/api/boards/:board/roadmap/categories/:id', async (c) => {
    await deleteCategory({ tracker, store }, c.var.actor, c.req.param('id'))
    return c.json({ ok: true })
  })
  app.patch('/api/boards/:board/roadmap/epics/:ref', async (c) => {
    const body = await c.req.json<{ tag?: unknown; category?: unknown; position?: unknown }>()
    const orNull = (v: unknown, what: string): string | null | undefined => {
      if (v === undefined || v === null || typeof v === 'string') return v
      throw new InvalidInput(`${what} is a string, or null to take it off`)
    }
    if (body.position !== undefined && typeof body.position !== 'number')
      throw new InvalidInput('position is a number')
    return c.json(
      await placeEpic({ tracker, store }, c.var.actor, c.req.param('ref'), {
        ...(body.tag === undefined ? {} : { tag: orNull(body.tag, 'tag') }),
        ...(body.category === undefined ? {} : { category: orNull(body.category, 'category') }),
        ...(body.position === undefined ? {} : { position: body.position }),
      }),
    )
  })
  const phaseFields = (body: Record<string, unknown>) => {
    const out: { type?: string; start?: string; end?: string } = {}
    for (const key of ['type', 'start', 'end'] as const) {
      const v = body[key]
      if (v === undefined) continue
      if (typeof v !== 'string') throw new InvalidInput(`${key} is a string`)
      out[key] = v
    }
    return out
  }
  app.post('/api/boards/:board/roadmap/phases', async (c) => {
    const body = await c.req.json<Record<string, unknown>>()
    const { type, start, end } = phaseFields(body)
    if (
      typeof body['epic'] !== 'string' ||
      type === undefined ||
      start === undefined ||
      end === undefined
    )
      throw new InvalidInput('a phase takes epic, type, start and end')
    return c.json(
      await addPhase({ tracker, store }, c.var.actor, body['epic'], { type, start, end }),
      201,
    )
  })
  app.patch('/api/boards/:board/roadmap/phases/:id', async (c) =>
    c.json(
      await updatePhase(
        { tracker, store },
        c.var.actor,
        c.req.param('id'),
        phaseFields(await c.req.json<Record<string, unknown>>()),
      ),
    ),
  )
  app.delete('/api/boards/:board/roadmap/phases/:id', async (c) => {
    await deletePhase({ tracker, store }, c.var.actor, c.req.param('id'))
    return c.json({ ok: true })
  })
  app.delete('/api/boards/:board/epics/:ref', async (c) => {
    await deleteEpic({ tracker, store }, c.var.actor, c.req.param('ref'))
    return c.json({ ok: true })
  })
  app.put('/api/boards/:board/items/:ref/epic', async (c) => {
    const body = await c.req.json<{ epic?: unknown }>()
    if (body.epic !== null && typeof body.epic !== 'string')
      throw new InvalidInput('epic is an epic ref, or null to take the item out')
    return c.json(await setEpic(tracker, c.req.param('ref'), body.epic ?? undefined))
  })
  app.post('/api/boards/:board/items/:ref/comments', async (c) => {
    const body = await c.req.json<{ body?: unknown }>()
    const comment = await addComment(tracker, {
      ref: c.req.param('ref'),
      body: typeof body.body === 'string' ? body.body : '',
    })
    return c.json(comment, 201)
  })
  app.get('/api/boards/:board/tasks/:ref', async (c) =>
    c.json(marked(await getTask(tracker, store, c.req.param('ref')), c.var.actor.displayName)),
  )
  app.post('/api/boards/:board/tasks/:ref/transition', async (c) => {
    const body = await c.req.json<{ from?: unknown; to?: unknown }>()
    if (typeof body.from !== 'string' || typeof body.to !== 'string')
      throw new InvalidInput('from and to are required')
    return c.json(
      await moveTask({ tracker, store }, { ref: c.req.param('ref'), from: body.from, to: body.to }),
    )
  })
  app.patch('/api/boards/:board/tasks/:ref', async (c) => {
    const body = await c.req.json<UnitEdit>()
    if (typeof body.expectedVersion !== 'string')
      throw new InvalidInput('expectedVersion is required')
    return c.json(
      await updateTask(
        { tracker, store },
        {
          ref: c.req.param('ref'),
          expectedVersion: body.expectedVersion,
          ...(typeof body.title === 'string' ? { title: body.title } : {}),
          ...(typeof body.body === 'string' ? { body: body.body } : {}),
          ...sectionsOf(body.sections),
        },
      ),
    )
  })
  app.post('/api/boards/:board/items/:ref/tasks', async (c) => {
    const body = await c.req.json<{ title?: unknown; body?: unknown; status?: unknown }>()
    if (typeof body.title !== 'string' || typeof body.status !== 'string')
      throw new InvalidInput('title and status are required')
    return c.json(
      await addTask({ tracker, store }, c.req.param('ref'), {
        title: body.title,
        body: typeof body.body === 'string' ? body.body : '',
        status: body.status,
        blockedBy: [],
      }),
    )
  })
  app.delete('/api/boards/:board/tasks/:ref', async (c) => {
    await deleteTask({ tracker, store }, c.req.param('ref'))
    return c.json({ ok: true })
  })
  // Items and tasks alike: the ref says which.
  for (const kind of ['items', 'tasks'])
    app.delete(`/api/boards/:board/${kind}/:ref/comments/:id`, async (c) => {
      await deleteComment(tracker, {
        ref: c.req.param('ref'),
        id: c.req.param('id'),
        by: c.var.actor.displayName,
      })
      return c.json({ ok: true })
    })
  app.post('/api/boards/:board/tasks/:ref/comments', async (c) => {
    const body = await c.req.json<{ body?: unknown }>()
    const comment = await addComment(tracker, {
      ref: c.req.param('ref'),
      body: typeof body.body === 'string' ? body.body : '',
    })
    return c.json(comment, 201)
  })
  app.post(
    '/api/boards/:board/items/:ref/attachments',
    // Room for the multipart envelope around a file at the limit.
    bodyLimit({
      maxSize: MAX_ATTACHMENT_BYTES + 64 * 1024,
      onError: (c) => c.json({ error: 'file is larger than 10 MB' }, 413),
    }),
    async (c) => {
      const file = (await c.req.parseBody())['file']
      if (!(file instanceof File)) throw new InvalidInput('send the file as multipart field "file"')
      const attachment = await addAttachment(tracker, c.req.param('ref'), {
        filename: file.name,
        mimeType: file.type,
        data: new Uint8Array(await file.arrayBuffer()),
      })
      return c.json(attachment, 201)
    },
  )
  app.delete('/api/boards/:board/items/:ref/attachments/:id', async (c) => {
    await deleteAttachment(tracker, c.req.param('ref'), c.req.param('id'))
    return c.json({ ok: true })
  })
  app.get('/api/boards/:board/items/:ref/attachments/:id', async (c) => {
    const { attachment, data } = await tracker.readAttachment(c.req.param('ref'), c.req.param('id'))
    // Attachments are anyone's upload, so only raster images display in the page. Anything
    // else, SVG included (it can carry script), downloads as an opaque file.
    const inline = INLINE_IMAGES.has(attachment.mimeType)
    return c.body(data as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': inline ? attachment.mimeType : 'application/octet-stream',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeRfc5987(attachment.filename)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    })
  })
  // Stateless (no sessionIdGenerator): a fresh server and transport per request, as the SDK
  // recommends for that mode.
  // One board per address, /mcp?board=id, the first one this person sees without it (D155).
  app.all('/mcp', async (c) => {
    const id = c.req.query('board')
    const runtime = id === undefined ? boards.visible(c.var.actor)[0] : boards.get(c.var.actor, id)
    if (runtime === undefined) return c.json({ error: 'you see no board' }, 403)
    return here.run(runtime, async () => {
      const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
      const bearer = /^Bearer (.+)$/.exec(c.req.header('Authorization') ?? '')?.[1]
      const guard = bearer === undefined ? undefined : assistant?.guard(bearer)
      const listed = boards.view(c.var.actor)
      await createMcpServer({
        clock,
        tracker,
        store,
        flow,
        closings: trackerSettings,
        approvals,
        actor: c.var.actor,
        board: runtime.board,
        boards: boards.visible(c.var.actor).map((r) => r.board),
        ...(listed.version === undefined ? {} : { boardsVersion: listed.version }),
        ...(guard === undefined ? {} : { guard }),
        settings: {
          instance: { saved: () => instance.saved(), save: saveGeneral },
          trackerSettings,
          checkFlow,
          flowHistory: async (actor) => ({ versions: await flowVersions(actor) }),
          storeSettings,
          agentSettings,
          ...(repos === undefined ? {} : { repos }),
          ...(assistant === undefined ? {} : { assistant }),
          boards,
          ...(settingsIO === undefined ? {} : { settingsIO }),
          ...(auth === undefined ? {} : { auth: auth.port }),
        },
      }).connect(transport)
      return transport.handleRequest(c.req.raw)
    })
  })
  // The facade for agents the engine started: only a live Run's token gets in.
  app.all('/agent-mcp', async (c) => {
    const token = /^Bearer (.+)$/.exec(c.req.header('Authorization') ?? '')?.[1]
    const held = token === undefined ? undefined : tokens.resolve(token)
    // The Run's own board, which a removed board no longer is.
    const runtime = boards.all().find((r) => r.board.id === held?.board)
    const run =
      held === undefined || runtime === undefined
        ? undefined
        : await runtime.store.getRun(held.runId)
    const rule = held?.rule
    if (runtime === undefined || run?.state !== 'running' || rule === undefined)
      return c.json({ error: 'not a live run token' }, 401)
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
    await createAgentMcpServer({
      tracker: runtime.tracker.port,
      store: runtime.store,
      run,
      rule,
      ask: (call, signal) =>
        approvals.ask(
          { board: runtime.board.id, runId: run.id, item: run.item, agent: run.agent, ...call },
          signal,
        ),
      ...(repos === undefined ? {} : { repos }),
    }).connect(transport)
    return transport.handleRequest(c.req.raw)
  })
  // The board has no client-side routes: / and its assets are all there is.
  if (webDir !== undefined) {
    // The page names its assets by content hash: the page is asked for again every time, so a
    // new version of souzu shows at once, and an asset never changes under its name.
    app.use(async (c, next) => {
      await next()
      if (c.res.status !== 200) return
      c.header(
        'Cache-Control',
        c.req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      )
    })
    app.use(serveStatic({ root: webDir }))
  }
  return app
}
