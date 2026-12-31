import {
  assertEditsInstance,
  clearHeartbeat,
  InvalidInput,
  saveInstance,
  chooseClosing,
  closingDraft,
  defaultStationName,
  matchStatuses,
  pauseEngine,
  TASK_STATUSES,
  syncSource,
  withSourcedItems,
  itemStatusNames,
  unmatchedStatuses,
  withRanking,
  withSharedStatuses,
  withUnkeyedItems,
  withLocalSprints,
  withLocalEpics,
  withLocalAssignees,
  withLocalDueDates,
  withLocalCriteria,
  withLocalEstimates,
  readScale,
  takesEstimates,
  type EstimateScale,
  type Failed,
  withStatusHistory,
  withArchive,
  settleLocalSprints,
  unkeyedStation,
  type Account,
  type Board,
  type OptionChoice,
  type OptionField,
  type OptionsForm,
  type PluginContext,
  type SourcePort,
  type StorePort,
  type TrackerPort,
} from '@souzu/core'
import { trackerStatuses, withKeys, type LiveFlow } from './flow'
import { offeredPlugins, type OfferedPlugin } from './plugin-catalog'
import {
  loadSource,
  loadTracker,
  loadTrackerForm,
  providesSource,
  providesTracker,
} from './plugin-loader'
import {
  checkRequired,
  getPath,
  isObject,
  keepSecrets,
  mapSecrets,
  sameOptions,
  secretKeys,
  withoutSecrets,
  type Raw,
} from './options-form'
import type { Secrets } from './secrets'

// How the board plans its items, whichever tracker holds them: the Planning page (D237).
export interface Planning {
  // How many weeks a sprint runs on a tracker without sprints of its own; left out, the board
  // runs none (D201).
  sprintWeeks?: number
  // Whether items have acceptance criteria apart from the body, on a tracker without text
  // fields of its own (D232). Turned off, what was written stays kept.
  acceptanceCriteria?: true
  // How items are estimated (D236); left out is 1, 2, 3, 5, 8, 13.
  estimates?: EstimateScale
}

// Which tracker the engine runs on, kept in the store and edited by an admin on the Tracker
// page (D105), with the planning beside it, as a tracker is opened with both. Options hold their
// secrets in the clear here; only the store sees them sealed.
export interface TrackerSettings extends Planning {
  plugin: string
  options: Record<string, unknown>
}

// What a saved sprintWeeks may be.
export function parseSprintWeeks(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 8)
    throw new InvalidInput('a sprint runs 1 to 8 weeks')
  return value
}

// What a saved acceptanceCriteria may be; off is left out.
export function parseAcceptanceCriteria(value: unknown): true | undefined {
  if (value === undefined || value === null || value === false) return undefined
  if (value !== true) throw new InvalidInput('acceptanceCriteria is true or false')
  return true
}

// What saved estimates may be; the default is left out.
export function parseEstimates(value: unknown): EstimateScale | undefined {
  const read = readScale(value)
  if (typeof read === 'string') throw new InvalidInput(`estimates: ${read}`)
  return read.scale
}

// Until an admin picks one (D1).
export const DEFAULT_TRACKER: TrackerSettings = { plugin: '@souzu/sqlite', options: {} }

// What the Tracker page shows: never a secret, only whether it is set.
export interface TrackerView {
  version?: number
  plugin: string
  options: Raw
  secretsSet: string[]
  fields: OptionField[]
  lookup: boolean
}

// What the Planning page shows.
export interface PlanningView extends Planning {
  // The tracker's own: both are saved in one document.
  version?: number
  // Whether the board can run sprints of souzu's own: not on a tracker with its own (D201).
  localSprints: boolean
  // Whether souzu can keep acceptance criteria itself: not on a tracker with text fields of its
  // own (D232).
  localCriteria: boolean
  // Whether the tracker's board takes estimates now, as Jira's may not (D236).
  takesEstimates: boolean
}

export interface LiveTracker {
  // Forwards to the tracker in use, so whatever holds it follows a save.
  readonly port: TrackerPort
  // The same tracker with nothing left out: port lists only what the board shows, without the
  // backlog, the sprints not under way and the archive. For asking whether any card is left
  // before a change that would lose it.
  readonly every: TrackerPort
  current(): TrackerSettings
  view(): Promise<TrackerView>
  // The official tracker plugins, installed or not (D146).
  plugins(): OfferedPlugin[]
  // One round of bringing a source's issues in and closing the finished ones (D154); nothing
  // when the board is on a tracker of its own.
  // failed is told of each card or issue it could not get through (D242).
  sync(failed: Failed): Promise<void>
  // Whether the board's items come from a source, whose issues a move to done closes (D158).
  sourced(): boolean
  // Where a source's issues live, when one feeds the board and says so.
  place(): string | undefined
  // What a person moving ref to done is offered to leave on its issue; undefined when it came
  // from no source (D158).
  closingDraft(
    ref: string,
  ): Promise<{ issue: { name: string; url: string }; draft: string } | undefined>
  // Before moving ref to `to`: into done on a sourced board, keeps what the person chose to
  // leave on the issue, blank or left out for nothing (D158). Board and user MCP alike (D57).
  chooseClosing(ref: string, to: string, closing: string | undefined): Promise<void>
  // The form of any tracker plugin, for switching to it on the page.
  form(plugin: string): Promise<{ fields: OptionField[]; lookup: boolean }>
  choices(actor: Account, plugin: string, options: unknown): Promise<Record<string, OptionChoice[]>>
  save(
    actor: Account,
    expected: number | undefined,
    plugin: unknown,
    options: unknown,
  ): Promise<number>
  planning(): Promise<PlanningView>
  // Changes only what is given; null puts one back to its default.
  savePlanning(
    actor: Account,
    expected: number | undefined,
    changes: { [K in keyof Planning]?: unknown },
  ): Promise<number>
}

export interface TrackerDeps {
  store: StorePort
  // The board as it is now: who sees it is who its items can be assigned to (D218).
  board(): Board
  flow: LiveFlow
  secrets: Secrets
  ctx: Omit<PluginContext, 'statuses'>
  // The store's plugin, whose tracker holds the board when a source is picked (D154).
  storePlugin: string
  engineId: string
  // Told once the board moved to another tracker, whose poll default may differ.
  switched?: () => void
  // An error message when another engine already runs the rules on this tracker (D66).
  otherEngine(tracker: TrackerPort): Promise<string | undefined>
  // The other boards this engine runs, and where the issues of each come from (D245).
  otherBoards(): { name: string; place: string | undefined }[]
}

// An error message when another board brings its cards in from the same place. Each issue has one
// link in the store, so two boards would take it from each other and bring it in again every
// round (D245). A tracker's heartbeat tells two boards apart (D66); a source has none.
export function sharedPlace(
  source: SourcePort | undefined,
  others: ReturnType<TrackerDeps['otherBoards']>,
): string | undefined {
  if (source?.place === undefined) return undefined
  const same = others.find((o) => o.place === source.place)
  return same === undefined
    ? undefined
    : `board ${same.name} already brings in the issues of ${source.place}: a repo or project feeds one board`
}

// The tracker as last saved, its secrets opened. Never saved, it is the store's plugin when
// that is a tracker too, so a store picked in init brings its tracker along (D131).
export async function readTrackerSettings(
  store: StorePort,
  secrets: Secrets,
  configDir: string,
  storePlugin: string,
): Promise<{ settings: TrackerSettings; version?: number }> {
  const latest = await store.latestSettings('tracker')
  if (latest === undefined)
    return {
      settings: (await providesTracker(storePlugin, configDir))
        ? { plugin: storePlugin, options: {} }
        : DEFAULT_TRACKER,
    }
  const value = latest.value as TrackerSettings
  const form = await loadTrackerForm(value.plugin, configDir)
  return {
    settings: {
      plugin: value.plugin,
      options: mapSecrets(value.options, secretKeys(form, value.options), (v) => secrets.open(v)),
      ...(value.sprintWeeks === undefined ? {} : { sprintWeeks: value.sprintWeeks }),
      ...(value.acceptanceCriteria === true ? { acceptanceCriteria: true as const } : {}),
      ...(value.estimates === undefined ? {} : { estimates: value.estimates }),
    },
    version: latest.version,
  }
}

// What a saved choice runs on: the plugin's own tracker, or, for a source, the store plugin's
// tracker with its options left blank (the built-in sqlite when the store has none) and the
// issue read into each item brought in (D154).
export async function openTracker(
  settings: TrackerSettings,
  deps: { configDir: string; ctx: PluginContext; store: StorePort; storePlugin: string },
): Promise<{ tracker: TrackerPort; source?: SourcePort }> {
  const { configDir, ctx, store, storePlugin } = deps
  if (!(await providesSource(settings.plugin, configDir)))
    return { tracker: await loadTracker(settings.plugin, settings.options, configDir, ctx) }
  const source = await loadSource(settings.plugin, settings.options, configDir, ctx)
  const local = (await providesTracker(storePlugin, configDir)) ? storePlugin : '@souzu/sqlite'
  const tracker = await loadTracker(local, {}, configDir, ctx)
  return { tracker: withSourcedItems(tracker, source, store), source }
}

export async function createLiveTracker(
  deps: TrackerDeps,
  initial: { settings: TrackerSettings; version?: number },
): Promise<LiveTracker> {
  const { store, flow, secrets, ctx } = deps
  const build = async (
    settings: TrackerSettings,
  ): Promise<{
    tracker: TrackerPort
    source?: SourcePort
    localSprints: boolean
    localCriteria: boolean
    // The tracker under the backlog, which lists every item (D201).
    unplanned?: TrackerPort
    // The board's tracker without the backlog cut, for a source to match its issues against
    // and to bring new ones into the backlog.
    whole: TrackerPort
    every: TrackerPort
  }> => {
    const opened = await openTracker(settings, {
      configDir: ctx.configDir,
      ctx: { ...ctx, statuses: flow.statuses },
      store,
      storePlugin: deps.storePlugin,
    })
    // A tracker without assignees of its own hands items to souzu's accounts (D218). A source's
    // items are its people's (D158, D233).
    const assigned =
      opened.source === undefined && opened.tracker.assign === undefined
        ? withLocalAssignees(opened.tracker, store, deps.board)
        : opened.tracker
    const dated =
      assigned.setDueDate === undefined
        ? withLocalDueDates(assigned, store, opened.source)
        : assigned
    const localCriteria = opened.tracker.keepsSections !== true
    if (!localCriteria && settings.acceptanceCriteria === true)
      throw new InvalidInput('this tracker has text fields of its own: pick them in its options')
    const worded = settings.acceptanceCriteria === true ? withLocalCriteria(dated, store) : dated
    const peopled = worded.setEstimate === undefined ? withLocalEstimates(worded, store) : worded
    // A tracker without epics of its own gets souzu's, as it gets sprints; on a board fed by
    // issues that nest, each is an issue there too (D207).
    const own =
      peopled.epics === undefined ? withLocalEpics(peopled, store, opened.source) : peopled
    const localSprints = own.sprints === undefined
    if (!localSprints && settings.sprintWeeks !== undefined)
      throw new InvalidInput('this tracker runs its own sprints')
    // A local board, issue-fed ones included, always has a backlog; sprints only when it runs
    // them (D201, D204).
    const inner = localSprints
      ? withLocalSprints(own, store, ctx.clock, settings.sprintWeeks !== undefined, () =>
          flow.current().workflow.statuses.map((s) => s.id),
        )
      : own
    const archiving = (t: TrackerPort): TrackerPort => withArchive(t, store, ctx.clock)
    const layered = (t: TrackerPort): TrackerPort =>
      withStatusHistory(
        withRanking(
          withSharedStatuses(
            withUnkeyedItems(t, flow.statuses, () => unkeyedStation(flow.current().workflow.roles)),
            store,
            flow.statuses,
          ),
        ),
        store,
        ctx.clock,
      )
    return {
      ...opened,
      localSprints,
      localCriteria,
      ...(localSprints ? { unplanned: own } : {}),
      tracker: layered(archiving(inner)),
      whole: layered(archiving(own)),
      every: layered(own),
    }
  }
  // The store in line with the board's setting, keeping the board's cards (D201).
  const settle = async (
    built: { unplanned?: TrackerPort },
    settings: TrackerSettings,
  ): Promise<void> => {
    if (built.unplanned === undefined) return
    const { workflow } = flow.current()
    await settleLocalSprints(
      { tracker: built.unplanned, store, clock: ctx.clock },
      workflow.statuses.map((s) => s.id),
      workflow.roles.done,
      settings.sprintWeeks,
    )
  }
  // The stations the tracker does not know yet, keyed to its statuses of the same name, so its
  // cards show in their own columns from the start (D224). What has no match waits for a person,
  // and no agent starts meanwhile. With nothing left to wait for the engine is paused instead:
  // else agents would take up cards people are on, the moment the tracker is connected.
  const matchByName = async (actor: Account): Promise<void> => {
    const held = await trackerStatuses(port)
    if (held === null || flow.unmatched.length === 0) return
    const { workflow } = flow.current()
    const item = matchStatuses(
      workflow.statuses.filter((s) => flow.unmatched.includes(s.id)),
      held.item,
    )
    const task = matchStatuses(
      TASK_STATUSES.filter((s) => flow.unmatched.includes(`task ${s}`)).map((id) => ({
        id,
        name: defaultStationName(id),
      })),
      held.task,
    )
    const found = Object.keys(item).length + Object.keys(task).length
    if (found === 0) return
    if (found === flow.unmatched.length) await pauseEngine(store, false)
    const { version: expected, flow: raw } = flow.saved()
    await flow.save({ tracker: every, store }, actor, expected, withKeys(raw, { item, task }))
  }
  let settings = initial.settings
  let version = initial.version
  const first = await build(settings)
  let target = first.tracker
  let source = first.source
  let localSprints = first.localSprints
  let localCriteria = first.localCriteria
  let whole = first.whole
  let unfiltered = first.every
  await settle(first, settings)
  // Whichever is in use at the moment of the call.
  const following = (now: () => TrackerPort): TrackerPort =>
    new Proxy({} as TrackerPort, {
      get: (_, key) => {
        const t = now()
        const v = t[key as keyof TrackerPort]
        return typeof v === 'function' ? v.bind(t) : v
      },
      has: (_, key) => key in now(),
    })
  const port = following(() => target)
  const every = following(() => unfiltered)
  const formOf = async (plugin: string) => {
    try {
      return await loadTrackerForm(plugin, ctx.configDir)
    } catch (e) {
      throw new InvalidInput(e instanceof Error ? e.message : String(e))
    }
  }
  // A secret left blank keeps the one in use when the plugin stays the same.
  const filled = (plugin: string, options: Raw, form: OptionsForm | undefined): Raw =>
    keepSecrets(
      options,
      secretKeys(form, options),
      plugin === settings.plugin ? settings.options : undefined,
    )
  // What of the planning is set.
  const planned = ({ sprintWeeks, acceptanceCriteria, estimates }: Planning): Planning => ({
    ...(sprintWeeks === undefined ? {} : { sprintWeeks }),
    ...(acceptanceCriteria === undefined ? {} : { acceptanceCriteria }),
    ...(estimates === undefined ? {} : { estimates }),
  })
  // Checks what is asked for, opens the tracker on it, saves it and puts the board on it.
  const apply = async (
    actor: Account,
    expected: number | undefined,
    next: TrackerSettings,
    form: OptionsForm | undefined,
  ): Promise<number> => {
    const secret = secretKeys(form, next.options, settings.options)
    const missing = checkRequired(next.options, form)
    if (missing !== undefined) throw new InvalidInput(missing)
    // Only the secrets changed: the same tracker with a new token, nothing to move off it.
    // A field that only narrows whose items are taken moves nothing either, but it picks
    // another heartbeat to keep (D133).
    const narrowing = (form?.fields ?? []).filter((f) => f.narrows === true).map((f) => f.key)
    const scoping = (form?.fields ?? []).filter((f) => f.scopes === true).map((f) => f.key)
    const differs = (ignored: string[]) =>
      next.plugin !== settings.plugin ||
      !sameOptions(withoutSecrets(next.options, ignored), withoutSecrets(settings.options, ignored))
    const moves = differs([...secret, ...narrowing, ...scoping])
    const rescoped = !moves && differs([...secret, ...narrowing])
    const retargets = differs(secret)
    // A looked-up value only means something in the place it was looked up in: one kept
    // from another Jira project saves fine and then finds nothing.
    if (retargets && form?.choices !== undefined) {
      let looked: Record<string, OptionChoice[]>
      try {
        looked = await form.choices(next.options)
      } catch (e) {
        throw new InvalidInput(e instanceof Error ? e.message : String(e))
      }
      for (const f of form.fields) {
        const at = getPath(next.options, f.key)
        const list = looked[f.key]
        if (list === undefined) continue
        for (const value of Array.isArray(at) ? at : [at]) {
          if (typeof value !== 'string' || value === '') continue
          if (!list.some((c) => c.value === value))
            throw new InvalidInput(`${f.label}: ${value} is not one to pick here, look it up again`)
        }
      }
    }
    // A status the tracker lacks holds nothing, and Jira refuses to search for one.
    const ids = flow
      .current()
      .workflow.statuses.map((s) => s.id)
      .filter((id) => !flow.unmatched.includes(id))
    if (moves) {
      if ((await store.liveRuns()).length > 0)
        throw new InvalidInput('agents are running: stop them before changing the tracker')
      const left = await every.list('item', ids)
      const refs = left.map((i) => i.ref).join(', ')
      if (left.length > 0)
        throw new InvalidInput(
          next.plugin === settings.plugin
            ? `the board still has items, and these settings change only on an empty board: ${refs}`
            : `empty the board before switching trackers; its items do not move over: ${refs}`,
        )
    }
    let built: Awaited<ReturnType<typeof build>>
    try {
      built = await build(next)
    } catch (e) {
      throw new InvalidInput(e instanceof Error ? e.message : String(e))
    }
    if (rescoped) {
      const [before, after] = await Promise.all([
        port.list('item', ids),
        built.tracker.list('item', ids),
      ])
      const stay = new Set(after.map((i) => i.ref))
      const gone = before.filter((i) => !stay.has(i.ref)).map((i) => i.ref)
      if (gone.length > 0)
        throw new InvalidInput(
          `these items would leave the board, so finish or move them first: ${gone.join(', ')}`,
        )
    }
    if (retargets) {
      const other =
        sharedPlace(built.source, deps.otherBoards()) ?? (await deps.otherEngine(built.tracker))
      if (other !== undefined) throw new InvalidInput(other)
    }
    const saved = await saveInstance(store, 'tracker', actor, expected, {
      plugin: next.plugin,
      options: mapSecrets(next.options, secret, (v) => secrets.seal(v)),
      ...planned(next),
    })
    const before = target
    target = built.tracker
    source = built.source
    localSprints = built.localSprints
    localCriteria = built.localCriteria
    whole = built.whole
    unfiltered = built.every
    settings = next
    await settle(built, next)
    version = saved.version
    if (retargets) await clearHeartbeat(before, deps.engineId).catch(() => {})
    if (moves) deps.switched?.()
    flow.unmatched = await unmatchedStatuses(port, flow.current().statuses)
    if (retargets) await matchByName(actor)
    return saved.version
  }
  return {
    port,
    every,
    current: () => settings,
    async view() {
      const form = await loadTrackerForm(settings.plugin, ctx.configDir)
      const secret = secretKeys(form, settings.options)
      return {
        ...(version === undefined ? {} : { version }),
        plugin: settings.plugin,
        options: withoutSecrets(settings.options, secret),
        secretsSet: secret.filter((k) => getPath(settings.options, k) !== undefined),
        fields: form?.fields ?? [],
        lookup: form?.choices !== undefined,
      }
    },
    async planning() {
      const { sprintWeeks, acceptanceCriteria, estimates } = settings
      return {
        ...(version === undefined ? {} : { version }),
        ...(sprintWeeks === undefined ? {} : { sprintWeeks }),
        ...(acceptanceCriteria === true ? { acceptanceCriteria } : {}),
        ...(estimates === undefined ? {} : { estimates }),
        localSprints,
        localCriteria,
        takesEstimates: await takesEstimates(port),
      }
    },
    plugins: () => offeredPlugins('tracker', ctx.configDir),
    async sync(failed) {
      if (source === undefined) return
      const shared = sharedPlace(source, deps.otherBoards())
      if (shared !== undefined) throw new Error(shared)
      const { workflow } = flow.current()
      await syncSource(
        { tracker: whole, store, source, named: itemStatusNames(workflow), failed },
        workflow.roles,
        workflow.statuses.map((s) => s.id).filter((id) => !flow.unmatched.includes(id)),
      )
    },
    sourced: () => source !== undefined,
    place: () => source?.place,
    async closingDraft(ref) {
      return source === undefined ? undefined : closingDraft({ store, source }, ref)
    },
    async chooseClosing(ref, to, closing) {
      if (source === undefined || to !== flow.current().workflow.roles.done) return
      await chooseClosing(store, ref, closing)
    },
    async form(plugin) {
      const form = await formOf(plugin)
      return { fields: form?.fields ?? [], lookup: form?.choices !== undefined }
    },
    async choices(actor, plugin, options) {
      assertEditsInstance(actor)
      const form = await formOf(plugin)
      if (form?.choices === undefined) return {}
      try {
        return await form.choices(filled(plugin, isObject(options) ? options : {}, form))
      } catch (e) {
        throw new InvalidInput(e instanceof Error ? e.message : String(e))
      }
    },
    async save(actor, expected, rawPlugin, rawOptions) {
      assertEditsInstance(actor)
      if (typeof rawPlugin !== 'string' || rawPlugin === '')
        throw new InvalidInput('plugin must be a package name or a folder')
      if (rawOptions !== undefined && !isObject(rawOptions))
        throw new InvalidInput('options must be an object')
      const form = await formOf(rawPlugin)
      return apply(
        actor,
        expected,
        {
          plugin: rawPlugin,
          options: filled(rawPlugin, rawOptions ?? {}, form),
          // Another tracker may have sprints and text fields of its own.
          ...planned(
            rawPlugin === settings.plugin
              ? settings
              : settings.estimates === undefined
                ? {}
                : { estimates: settings.estimates },
          ),
        },
        form,
      )
    },
    async savePlanning(actor, expected, changes) {
      assertEditsInstance(actor)
      const read = <K extends keyof Planning>(
        key: K,
        parse: (value: unknown) => Planning[K] | undefined,
      ): Planning[K] | undefined =>
        changes[key] === undefined ? settings[key] : parse(changes[key])
      const sprintWeeks = read('sprintWeeks', parseSprintWeeks)
      const acceptanceCriteria = read('acceptanceCriteria', parseAcceptanceCriteria)
      const estimates = read('estimates', parseEstimates)
      return apply(
        actor,
        expected,
        {
          plugin: settings.plugin,
          options: settings.options,
          ...(sprintWeeks === undefined ? {} : { sprintWeeks }),
          ...(acceptanceCriteria === undefined ? {} : { acceptanceCriteria }),
          ...(estimates === undefined ? {} : { estimates }),
        },
        await formOf(settings.plugin),
      )
    },
  }
}
