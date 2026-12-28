import {
  clearDone,
  listSprints,
  listCompleted,
  completedIn,
  archiveItems,
  restoreItems,
  listArchived,
  readStatistics,
  createSprint,
  enableBacklog,
  updateSprint,
  startSprint,
  completeSprint,
  correctStatusTimes,
  moveToSprint,
  addAttachment,
  deleteAttachment,
  deleteComment,
  addComment,
  createItem,
  deleteItem,
  addTask,
  deleteTask,
  getItem,
  getTask,
  holdItem,
  listBoard,
  moveItem,
  setDueDate,
  setEstimate,
  estimateSteps,
  takesEstimates,
  readSprintStatistics,
  importJira,
  planJiraImport,
  rankItem,
  moveTask,
  pauseEngine,
  releaseItem,
  answerItem,
  resumeEngine,
  stopRun,
  updateItem,
  assignItem,
  setEpic,
  createEpic,
  renameEpic,
  deleteEpic,
  readRoadmap,
  epicItems,
  epicProgress,
  placedEpics,
  passesFilter,
  NO_EPIC,
  createCategory,
  renameCategory,
  deleteCategory,
  moveCategory,
  placeEpic,
  addPhase,
  updatePhase,
  deletePhase,
  updateTask,
  saveRoadmapSettings,
  assertEditsFlow,
  STATION_COLOURS,
  Forbidden,
  type Account,
  type Board,
  type Clock,
  type StorePort,
  type TrackerPort,
} from '@souzu/core'
import manifest from '../package.json' with { type: 'json' }
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { json } from './tool-result'
import type { Approvals } from './approvals'
import { trackerStatuses, type LiveFlow } from './flow'
import type { LiveTracker } from './tracker-settings'
import {
  registerSettingsTools,
  SETTINGS_READS,
  SETTINGS_WRITES,
  type SettingsDeps,
} from './mcp-settings'

export interface McpDeps {
  clock: Clock
  tracker: TrackerPort
  store: StorePort
  // Read once: a server lives for one request.
  flow: LiveFlow
  // What a move to done leaves on the issue of a sourced board (D158), and how long a sprint
  // runs.
  closings: Pick<LiveTracker, 'sourced' | 'chooseClosing' | 'current'>
  approvals: Approvals
  actor: Account
  // The board this address serves, and every board the person sees, for list_boards (D155).
  board: Board
  boards: readonly Board[]
  // The version of the list of boards, for update_boards.
  boardsVersion?: number
  // The board's assistant (D205): what it changes waits for the person's yes on the board.
  guard?: McpGuard
  // The settings pages' tools; left out, the server has none of them.
  settings?: SettingsDeps
}

// A turn of the board's assistant, which the person watches in the chat.
export interface McpGuard {
  // Whether the conversation has searched or read the web, in this turn or an earlier one.
  webbed(): boolean
  // Shows the call in the chat and waits for the person: true once they confirm it.
  confirm(tool: string, input: unknown): Promise<boolean>
}

// The tools that only read; every other one changes something.
const READS = new Set([
  'list_boards',
  'list_board',
  'list_sprints',
  'list_completed',
  'list_archived',
  'get_statistics',
  'get_item',
  'list_people',
  'list_epics',
  'list_epic_items',
  'list_roadmap',
  'get_flow',
  'get_task',
  'get_attachment',
  'list_approvals',
  ...SETTINGS_READS,
])

// What the assistant does only once the person confirms it: what an admin sets up, and what
// cannot be taken back.
// approve_permission lets an engine agent run the call it waits on, e.g. a shell command.
const confirms = (name: string, input: unknown): boolean =>
  SETTINGS_WRITES.has(name) ||
  name.startsWith('delete_') ||
  name === 'approve_permission' ||
  // Turns a feature of the tracker's project on for everyone on it.
  name === 'enable_backlog' ||
  (name === 'import_jira' && (input as { apply?: unknown }).apply === true) ||
  (name === 'push_statuses' && (input as { apply?: unknown }).apply === true) ||
  // Moving the categories rewrites a label or component on every epic of the tracker.
  (name === 'update_roadmap_settings' &&
    (input as { categoriesIn?: unknown }).categoriesIn !== undefined)

const SECTIONS = z
  .record(z.string(), z.string())
  .optional()
  .describe(
    'Markdown by section id, for the sections get_item or get_task gives with an id, e.g. its ' +
      'acceptance criteria; empty text clears one. A section without an id is only read',
  )

// The user's own AI client (Claude Code, Codex) acting as the user: the same use cases as
// the board, so whatever a person can do on the board this can do too (D57).
export function createMcpServer({
  clock,
  tracker,
  store,
  flow,
  closings,
  approvals,
  actor,
  board,
  boards,
  boardsVersion,
  guard,
  settings,
}: McpDeps): McpServer {
  const { workflow, rules, holdLabel } = flow.current()
  const statuses = flow.statuses
  const server = new McpServer({ name: 'souzu', version: manifest.version })
  // An assistant's call waits for the person when it changes settings or deletes, and so does
  // every change in a turn that read the web, since a page can carry instructions (D213).
  if (guard !== undefined) {
    const register = server.registerTool.bind(server) as (...args: unknown[]) => unknown
    ;(server as { registerTool: unknown }).registerTool = (
      name: string,
      config: { inputSchema?: unknown },
      handler: (...args: unknown[]) => unknown,
    ) =>
      register(name, config, async (...args: unknown[]) => {
        // A tool without an input schema is called with the request context alone.
        const input = config.inputSchema === undefined ? {} : args[0]
        if (
          !READS.has(name) &&
          (confirms(name, input) || guard.webbed()) &&
          !(await guard.confirm(name, input))
        )
          throw new Forbidden(
            'the person declined this: do not try it another way, ask them what they want instead',
          )
        return handler(...args)
      })
  }
  // A viewer's client gets the tools that read, so nothing else can be tried (D227).
  if (actor.access === 'viewer') {
    const register = server.registerTool.bind(server) as (...args: unknown[]) => unknown
    ;(server as { registerTool: unknown }).registerTool = (name: string, ...rest: unknown[]) =>
      READS.has(name) ? register(name, ...rest) : undefined
  }
  const { entry } = workflow.roles
  const noAgent = 'while no agent works on its item (stop_run first)'
  server.registerTool(
    'list_boards',
    {
      description:
        `Every board you can see; this address serves ${board.name} (id ${board.id}). Each board ` +
        'has its own tracker, flow and items; reach another one at this address with ' +
        '?board=<id> in place of what it has now. An admin also gets who sees each (people).',
      inputSchema: {},
    },
    async () =>
      json({
        serving: board.id,
        // Who sees each and the list's version, for an admin to change with update_boards.
        boards: boards.map((b) => (actor.access === 'admin' ? b : { id: b.id, name: b.name })),
        ...(actor.access === 'admin' && boardsVersion !== undefined
          ? { version: boardsVersion }
          : {}),
      }),
  )
  // What an item on this board can be estimated at (D236).
  const steps = async () =>
    (await takesEstimates(tracker)) ? estimateSteps(closings.current().estimates) : []
  server.registerTool(
    'list_board',
    {
      description:
        'List the board: one column per item status in board order, each with its items ' +
        'and `handledBy`: engine when a rule picks items up from it, person when items wait ' +
        'for a person there, absent otherwise, `colour`: the colour of its status badge, ' +
        'and `outcomes`: the statuses a person can ' +
        'send the item to from there, the last the main choice (move_item); ' +
        'and `roles`: which status new items start in (entry), where failed runs go ' +
        '(failure) and where finished items are (done); ' +
        'and `running`, the refs an agent is working on right now (`stopping`: of those, the ' +
        'ones told to stop and winding down), and `tasks`, per item ref ' +
        'that has tasks, how many are done out of how many, and `stale`, per item ref that has sat ' +
        'in its status for as many working days as the flow allows there (staleAfterDays), how ' +
        'many; and `holdLabel`: an item with it ' +
        'among its labels is on hold, and no agent starts on it; and `paused`: while true the ' +
        'engine starts no agent on any item. ' +
        'On a board with sprints, `sprints` is the one under way, whose items are listed. While ' +
        'none is, `upcoming` is the next one planned and its items are listed instead, without ' +
        '`tasks`: no agent works on them until start_sprint. ' +
        '`estimates` is the scale items are estimated on, each step with its name and points; an ' +
        'item’s `estimate` is in points. It is empty when the board does not estimate. ' +
        "With `assignee` set, the engine takes only that person's items; it does not narrow " +
        'what is listed. Everyone’s items are listed unless `people` or `unassigned` is given: ' +
        "then only those people's (ids as `assignee` holds them) and, with `unassigned`, the " +
        'ones nobody has. `text`, `epics`, `categories` and `tags` narrow it the same way: an ' +
        'item is listed when it matches every one given, and any of the values in it. ' +
        'Items created a few seconds ago may not be listed yet when the tracker is Jira.',
      inputSchema: {
        people: z
          .array(z.string())
          .optional()
          .describe("Only these people's items, by the tracker's id for them"),
        unassigned: z.boolean().optional().describe('Also the items nobody is assigned to'),
        text: z.string().optional().describe('Words that are all in the title or the ref'),
        epics: z
          .array(z.string())
          .optional()
          .describe(`Refs from list_epics; ${NO_EPIC} is the items under no epic`),
        categories: z
          .array(z.string())
          .optional()
          .describe(
            "Ids of the roadmap's categories, from list_roadmap: items whose epic is in one",
          ),
        tags: z
          .array(z.string())
          .optional()
          .describe("The roadmap's tags, from list_roadmap: items whose epic has one"),
      },
    },
    async ({ people, unassigned, text, epics, categories, tags }) => {
      // Only the roadmap's own parts need the epics read.
      const placed = categories || tags ? await placedEpics(tracker, store) : undefined
      const places = new Map(placed?.epics.map((e) => [e.ref, e]))
      const cards = {
        ...(text === undefined ? {} : { text }),
        ...(epics === undefined ? {} : { epics }),
        ...(categories === undefined ? {} : { categories }),
        ...(tags === undefined ? {} : { tags }),
      }
      const board = await listBoard(
        tracker,
        store,
        workflow,
        statuses.mapped('task'),
        rules,
        holdLabel,
        clock.now(),
        {
          ...(people === undefined ? {} : { people }),
          ...(unassigned === undefined ? {} : { unassigned }),
          match: (item) => passesFilter(item, cards, places),
        },
      )
      return json({ ...board, estimates: await steps() })
    },
  )
  server.registerTool(
    'create_item',
    {
      description:
        `Create an item. It starts in the ${entry} status, in the sprint the board shows on ` +
        'one with sprints, or in the backlog with backlog true. Returns the created item.',
      inputSchema: {
        title: z.string().describe('One line; must not be blank'),
        body: z.string().optional().describe('Plain text, may span lines'),
        backlog: z
          .boolean()
          .optional()
          .describe('On a board with sprints, put it in the backlog (default false)'),
      },
    },
    async ({ title, body, backlog }) =>
      json(
        await createItem(tracker, entry, { title, body: body ?? '', backlog: backlog === true }),
      ),
  )
  const sprintFields = {
    name: z.string().optional().describe('Left out on a new sprint, it is numbered'),
    goal: z.string().optional(),
    startDate: z.string().optional().describe('ISO 8601, e.g. 2027-01-04T09:00:00Z'),
    endDate: z
      .string()
      .optional()
      .describe('ISO 8601; a plan only, nothing closes the sprint then'),
  }
  server.registerTool(
    'list_sprints',
    {
      description:
        'On a board with sprints: the sprints not closed, and every item by where it is planned, ' +
        'one group per sprint and the backlog last (items in the done status are left out of ' +
        'the backlog). The board shows only the active sprint; the engine works on nothing else. ' +
        'A local board without sprints keeps a backlog alone: its one group marked board is what ' +
        'the board shows, and move_to_sprint with that id puts items on it. Fails on a board ' +
        'with neither.',
      inputSchema: {},
    },
    async () => json(await listSprints(tracker, flow.current().workflow)),
  )
  server.registerTool(
    'list_completed',
    {
      description:
        'Done work to look back on. On a board with sprints, without sprint: the closed sprints, ' +
        'the last completed first; with sprint: the items that sprint finished. On a board ' +
        'without sprints: every item in the done status, those cleared off the board too.',
      inputSchema: {
        sprint: z.string().optional().describe('A closed sprint id from this tool'),
      },
    },
    async ({ sprint }) =>
      json(
        sprint === undefined
          ? await listCompleted(tracker, flow.current().workflow)
          : await completedIn(tracker, flow.current().workflow, sprint),
      ),
  )
  server.registerTool(
    'archive_items',
    {
      description:
        'Archive items: they leave the board, the backlog and the history until restored, and ' +
        'agents at work on them stop. On Jira they are archived there too. Returns the refs ' +
        'whose agent was stopped.',
      inputSchema: { refs: z.array(z.string()).describe('Item refs') },
    },
    async ({ refs }) => json(await archiveItems({ tracker, store }, refs)),
  )
  server.registerTool(
    'restore_items',
    {
      description: 'Restore archived items to where they were.',
      inputSchema: { refs: z.array(z.string()).describe('Item refs from list_archived') },
    },
    async ({ refs }) => {
      await restoreItems(tracker, refs)
      return json({ ok: true })
    },
  )
  server.registerTool(
    'list_archived',
    {
      description:
        'The items archived from souzu, each with when, the first archived first. Items ' +
        'archived straight in Jira are not among them.',
      inputSchema: {},
    },
    async () => json(await listArchived(tracker)),
  )
  server.registerTool(
    'get_statistics',
    {
      description:
        "The board's numbers, for how work flows and where it is stuck. On a board that runs " +
        'sprints, sprints is the last 8 started, oldest first and the one under way last: ' +
        'planned is what was in it when it started, added what came in later, removed what was ' +
        'taken out before its end, done and unfinished how the rest ended, or stand now, each as ' +
        'items and points; unestimated is how many cards have no points. One that closed before ' +
        'souzu kept what is in a sprint is not there. Name one with sprint for its cards: how ' +
        'each came and ended, carried (how many of the sprints before left it unfinished), and ' +
        'stuck, their five longest stays in one status while it ran. ' +
        'The rest covers those sprints, or the last 8 weeks on a board without any. stuck: the ' +
        'five longest in one status now, in working days. weeks: the refs done in each week, ' +
        'named by its Monday, this week last. stays: per status but the first and done, the ' +
        'median working days before a card left it (days, left out with none) and over how many ' +
        'stays. toDone: the median working days from leaving the first status to done. rules: ' +
        'per rule, the cards it finished with and how many of them it got through in one Run, ' +
        'with no failure, no question and not sent back. since: when the first move was kept; ' +
        'what came before it is missing. Weekends and the holidays of the roadmap are no ' +
        'working days.',
      inputSchema: {
        sprint: z.string().optional().describe('A sprint id from sprints, for its cards'),
      },
    },
    async ({ sprint }) =>
      json(
        sprint === undefined
          ? await readStatistics({ tracker, store }, workflow, rules, clock.now())
          : await readSprintStatistics({ tracker, store }, workflow, sprint, clock.now()),
      ),
  )
  server.registerTool(
    'enable_backlog',
    {
      description:
        "Turn the tracker's own backlog on for this board, when list_board says backlogOff: " +
        'every item stays on the board, and items can then be kept off it in the backlog. It ' +
        'changes the tracker project for everyone on it. Only an admin.',
      inputSchema: {},
    },
    async () => {
      await enableBacklog(tracker, actor)
      return json({ ok: true })
    },
  )
  server.registerTool(
    'create_sprint',
    {
      description:
        'Create a sprint, not started. Only an admin or a maintainer. Returns the sprint.',
      inputSchema: sprintFields,
    },
    async (patch) => json(await createSprint(tracker, actor, patch)),
  )
  server.registerTool(
    'update_sprint',
    {
      description:
        "Change a sprint's name, goal or dates; fields left out stay. Only an admin or a " +
        'maintainer. Returns the sprint.',
      inputSchema: { id: z.string().describe('The sprint id from list_sprints'), ...sprintFields },
    },
    async ({ id, ...patch }) => json(await updateSprint(tracker, actor, id, patch)),
  )
  server.registerTool(
    'start_sprint',
    {
      description:
        'Start a sprint: the engine then works on its items. It runs from today to the Friday ' +
        'of its last week, or the working day before when that is a holiday, whatever was ' +
        'planned, unless startDate or endDate says otherwise. No other sprint may be under ' +
        'way. Only an admin or a maintainer.',
      inputSchema: {
        id: z.string().describe('The sprint id from list_sprints'),
        startDate: sprintFields.startDate,
        endDate: sprintFields.endDate,
      },
    },
    async ({ id, startDate, endDate }) =>
      json(
        await startSprint(
          { tracker, store, clock },
          actor,
          id,
          closings.current().sprintWeeks ?? 2,
          { startDate, endDate },
        ),
      ),
  )
  server.registerTool(
    'complete_sprint',
    {
      description:
        'Complete the sprint under way. Its items in the done status stay with it; the others ' +
        'move to where `to` says first, and agents at work on them stop. A completed sprint ' +
        'cannot be opened again. Only an admin or a maintainer. Returns the refs moved, the ' +
        'name of the sprint they went into, and the refs whose agent was stopped.',
      inputSchema: {
        id: z.string().describe('The sprint id from list_sprints'),
        to: z
          .enum(['backlog', 'sprint', 'new'])
          .describe('Where unfinished items go: the backlog, a sprint not started, or a new one'),
        sprint: z.string().optional().describe('With to sprint: that sprint id'),
      },
    },
    async ({ id, to, sprint }) =>
      json(
        await completeSprint(
          { tracker, store },
          flow.current().workflow,
          actor,
          id,
          to === 'sprint' ? { to, sprint: sprint ?? '' } : { to },
        ),
      ),
  )
  server.registerTool(
    'move_to_sprint',
    {
      description:
        'Move items into a sprint (or onto the board of a board with a backlog alone, id board), ' +
        'or into the backlog with sprint left out. Items leaving the board stop being worked ' +
        'on: agents at work on them stop. Returns the refs whose agent was stopped.',
      inputSchema: {
        refs: z.array(z.string()).describe('Item refs'),
        sprint: z.string().optional().describe('The sprint id; left out, the backlog'),
      },
    },
    async ({ refs, sprint }) => json(await moveToSprint({ tracker, store }, refs, sprint)),
  )
  server.registerTool(
    'move_item',
    {
      description:
        'Move an item to another status on the board. `from` is the status you last saw it in; ' +
        'if someone moved it since, the call fails and says where it is now, so read the board ' +
        'and decide again instead of retrying blindly. Moving an item into a status a rule ' +
        'watches starts an agent on it, which reads the notes left since its last run: to send ' +
        'work back, add_comment what to change first. Moving it back within a minute, with no ' +
        'agent on it since, leaves no record of either move. Returns the moved item.',
      inputSchema: {
        ref: z.string().describe('The item ref, e.g. TSK-12'),
        from: z.string().describe(`Logical status the item is in now, e.g. ${entry}`),
        to: z.string().describe('Logical status to move it to; must be a board column'),
        ...(closings.sourced()
          ? {
              closing_comment: z
                .string()
                .optional()
                .describe(
                  `Moving to ${workflow.roles.done ?? 'done'} closes the item's issue: what to ` +
                    'leave on it as it closes, as the person wants it worded. Left out, it closes ' +
                    'without a word.',
                ),
            }
          : {}),
      },
    },
    async ({ closing_comment, ...input }) => {
      await closings.chooseClosing(input.ref, input.to, closing_comment)
      return json(await moveItem({ tracker, store, clock }, workflow, input))
    },
  )
  server.registerTool(
    'import_jira',
    {
      description:
        'Bring the cards of a Jira CSV export onto a board that keeps its own, with their Jira ' +
        'refs; not on a board whose tracker is Jira. Without apply it changes nothing and ' +
        'answers the plan: what each issue type comes in as, which status of the board each ' +
        'Jira status goes to, the custom fields there are, and refs already here, which are ' +
        'left alone. Show the person the plan, then send it again with apply: true and what ' +
        'they changed. The engine is paused when cards land where an agent would start on ' +
        'them; the answer says so in paused. Only an admin or a maintainer.',
      inputSchema: {
        csv: z.string().describe('The whole file, as exported with all fields'),
        types: z
          .record(z.string(), z.enum(['item', 'epic', 'task', 'skip']))
          .optional()
          .describe('By issue type, where the plan is not right'),
        statuses: z
          .record(z.string(), z.string())
          .optional()
          .describe('Status of the board by Jira status, where the plan is not right'),
        fields: z
          .array(z.string())
          .optional()
          .describe('Custom fields to put under the description; left out, those the plan picked'),
        to: z.enum(['board', 'backlog']).default('board'),
        apply: z.boolean().optional(),
      },
    },
    async ({ csv, types, statuses: to_, fields, to, apply }) => {
      const plan = await planJiraImport({ tracker, store }, workflow, actor, csv)
      if (apply !== true) return json(plan)
      return json(
        await importJira({ tracker, store }, { workflow, rules }, actor, {
          csv,
          types: types ?? {},
          statuses: to_ ?? {},
          fields: fields ?? plan.fields.filter((f) => f.picked).map((f) => f.name),
          to,
        }),
      )
    },
  )
  server.registerTool(
    'set_due_date',
    {
      description:
        "Set the day an item is due, or leave due out to take it off. It is the item's dueDate " +
        'in list_board and get_item; the board marks one past its day red until it is done. On ' +
        'Jira and GitLab it is the due date of the issue. Returns the item.',
      inputSchema: {
        ref: z.string().describe('The item ref, e.g. TSK-12'),
        due: z.string().optional().describe('The day, as 2026-12-31'),
      },
    },
    async ({ ref, due }) => json(await setDueDate(tracker, ref, due)),
  )
  server.registerTool(
    'set_estimate',
    {
      description:
        "Set how big an item is, or leave estimate out to take it off. It is the item's " +
        'estimate in list_board, list_sprints and get_item, always in points; list_board gives ' +
        "the board's scale as estimates, each step with its name and points, and none when the " +
        'board does not estimate. On Jira it is the field its board estimates in. Returns the item.',
      inputSchema: {
        ref: z.string().describe('The item ref, e.g. TSK-12'),
        estimate: z
          .union([z.number(), z.string()])
          .optional()
          .describe('Points, e.g. 3, or a name on the scale, e.g. M'),
      },
    },
    async ({ ref, estimate }) => json(await setEstimate(tracker, await steps(), ref, estimate)),
  )
  server.registerTool(
    'correct_status_times',
    {
      description:
        'Correct when an item entered a status, e.g. when work began days before anyone moved ' +
        'the card. Changes the times in statusHistory of get_item and what is counted from ' +
        'them, not the statuses or their order: a time cannot pass the entry before or after ' +
        'it, nor be in the future. Returns the whole statusHistory.',
      inputSchema: {
        ref: z.string().describe('The item ref, e.g. TSK-12'),
        edits: z
          .array(
            z.object({
              status: z.string().describe('The status of the entry, as in statusHistory'),
              was: z.string().describe('The `at` the entry has now, exactly as in statusHistory'),
              at: z.string().describe('The right time, ISO 8601 with an offset'),
            }),
          )
          .min(1),
      },
    },
    async ({ ref, edits }) =>
      json(await correctStatusTimes({ tracker, store, clock }, workflow, ref, edits)),
  )
  server.registerTool(
    'rank_item',
    {
      description:
        'Put an item just before or just after another one, to order the cards in a column; ' +
        'give exactly one of `before` and `after`. An item moved to another status goes to the ' +
        'bottom of it on its own. Returns ok.',
      inputSchema: {
        ref: z.string().describe('The item ref to place'),
        before: z.string().optional().describe('The item ref it goes just before'),
        after: z.string().optional().describe('The item ref it goes just after'),
      },
    },
    async (input) => {
      await rankItem(tracker, input)
      return json({ ok: true })
    },
  )
  server.registerTool(
    'answer_item',
    {
      description:
        'Answer what a Run stopped on, and let its rule carry on: leaves your answer as a ' +
        'comment, then moves the item to the status the rule of that Run watches, where it ' +
        'picks the item up again. get_item says where as answerTo. Fails unless the last Run ' +
        'ended in needs_input, blocked_manual, failed or max_attempts and moved the item where ' +
        'it is; then add a comment and move it yourself. `from` is as in move_item. Returns the ' +
        'moved item.',
      inputSchema: {
        ref: z.string().describe('The item ref'),
        from: z.string().describe('Logical status the item is in now'),
        answer: z.string().describe('Markdown; must not be blank'),
      },
    },
    async (input) => json(await answerItem(tracker, store, { workflow, rules }, input)),
  )
  server.registerTool(
    'hold_item',
    {
      description:
        `Put an item on hold (the ${holdLabel} label): no agent starts on it until it is ` +
        'released, and an agent working on it now is told to wind down; it is ended if it ' +
        'has not after a grace period. The item stays in its status. Returns the item.',
      inputSchema: { ref: z.string().describe('The item ref') },
    },
    async ({ ref }) => json(await holdItem({ tracker, store }, holdLabel, ref)),
  )
  server.registerTool(
    'release_item',
    {
      description:
        'Take an item off hold. From the next round agents may start on it again: an item ' +
        'whose agent was stopped picks up where its rule starts. Returns the item.',
      inputSchema: { ref: z.string().describe('The item ref') },
    },
    async ({ ref }) => json(await releaseItem(tracker, holdLabel, ref)),
  )
  server.registerTool(
    'stop_run',
    {
      description:
        'Stop the agents working on an item right now, and put the item on hold so none starts ' +
        'again until you release it. Nothing on the item moves: its status and tasks stay as ' +
        'the agents left them. Given a task that a dispatch rule runs on its own, only that ' +
        "task's agent stops and the task becomes manual: you took it over; the item's other " +
        'tasks carry on. Fails when no agent is running on it. Returns the item or the task.',
      inputSchema: { ref: z.string().describe('The item ref, or a task ref') },
    },
    async ({ ref }) => json(await stopRun({ tracker, store }, holdLabel, ref)),
  )
  server.registerTool(
    'clear_done',
    {
      description:
        'Clear the done column: the items in it now are left off the board (list_board counts ' +
        'them as cleared) and stay in the tracker. With show true, every cleared item comes back ' +
        'instead. Returns how many are cleared.',
      inputSchema: {
        show: z.boolean().optional().describe('Bring every cleared item back (default false)'),
      },
    },
    async ({ show }) =>
      json(await clearDone({ tracker, store }, flow.current().workflow, actor, show === true)),
  )
  server.registerTool(
    'pause_engine',
    {
      description:
        'Pause the engine: no agent starts on any item until resume_engine. Agents working ' +
        'now finish on their own, unless kill is true: then each is stopped at once, its item ' +
        'stays where it is and carries on after resuming. Returns the runs it stopped.',
      inputSchema: {
        kill: z.boolean().optional().describe('Also stop every agent working now (default false)'),
      },
    },
    async ({ kill }) => json({ stopped: await pauseEngine(store, kill === true) }),
  )
  server.registerTool(
    'resume_engine',
    {
      description:
        'Resume a paused engine: from the next round agents start on items again, including ' +
        'those whose agent was stopped by pausing.',
    },
    async () => {
      await resumeEngine(store)
      return json({ ok: true })
    },
  )
  server.registerTool(
    'get_item',
    {
      description:
        'Read one item: its fields (body is markdown), its comments oldest first, its ' +
        'attachments, its tasks oldest first (status, origin, and blockedBy: the tasks each ' +
        'waits for), its runs newest first (each agent run on it: rule, attempt, outcome), and ' +
        'statusHistory, when it entered each status, oldest first (correct_status_times fixes one). ' +
        "What a person can conclude in the item's status is that column's `outcomes` in " +
        'list_board. ' +
        '`version` is what update_item needs. In the body, ![x](attachment:<id>) ' +
        'is an attachment of this item; [[embed:<label>|...]] is tracker content markdown ' +
        'cannot express (a Jira mention, table...): keep the token as is to keep that content.',
      inputSchema: { ref: z.string().describe('The item ref, e.g. TSK-12') },
    },
    async ({ ref }) => json(await getItem(tracker, store, ref, rules)),
  )
  server.registerTool(
    'update_item',
    {
      description:
        "Change an item's title, body and/or sections. Pass the version from get_item; if someone " +
        'changed the item since, the call fails and returns it as it is now, so merge and retry ' +
        'instead of overwriting their change. A new title goes on its GitHub or GitLab issue ' +
        'too, where it came from one. Returns the updated item.',
      inputSchema: {
        ref: z.string(),
        version: z.string().describe('The version get_item returned'),
        title: z.string().optional(),
        body: z.string().optional().describe('Markdown; a single newline is a line break'),
        sections: SECTIONS,
      },
    },
    async ({ ref, version, title, body, sections }) =>
      json(
        await updateItem(tracker, {
          ref,
          expectedVersion: version,
          ...(title === undefined ? {} : { title }),
          ...(body === undefined ? {} : { body }),
          ...(sections === undefined ? {} : { sections }),
        }),
      ),
  )
  server.registerTool(
    'list_people',
    {
      description:
        'Who items can be assigned to, as { id, name }: the people on the tracker (Jira, GitHub, ' +
        "GitLab), or on a board souzu keeps itself, the accounts that see it. Empty when that board's " +
        'souzu has no accounts.',
    },
    async () => json((await tracker.people?.()) ?? []),
  )
  server.registerTool(
    'assign_item',
    {
      description:
        'Assign an item to someone from list_people, or leave assignee out to unassign it. ' +
        'On a board souzu keeps itself it only says whose the item is: agents work on it either ' +
        'way. On one fed by GitHub or GitLab issues it is written on the issue: when several ' +
        "people have it, the item's assignee makes way and the others stay. Returns the item.",
      inputSchema: {
        ref: z.string().describe('The item ref'),
        assignee: z.string().optional().describe('An id from list_people'),
      },
    },
    async ({ ref, assignee }) => json(await assignItem(tracker, ref, assignee)),
  )
  server.registerTool(
    'list_epics',
    {
      description:
        'The open epics an item can go under, as { ref, title }, with the tag and category (an id) ' +
        'the roadmap gives each. Empty when the tracker has none.',
    },
    async () => json((await placedEpics(tracker, store)).epics),
  )
  server.registerTool(
    'list_epic_items',
    {
      description:
        "The items under an epic, as the roadmap shows them when the epic is opened: each item's " +
        'ref, title and status, done ones included.',
      inputSchema: { epic: z.string().describe('A ref from list_epics or list_roadmap') },
    },
    async ({ epic }) => json(await epicItems(tracker, workflow, epic)),
  )
  server.registerTool(
    'set_epic',
    {
      description:
        'Put an item under an epic from list_epics, or leave epic out to take it out of its ' +
        'epic. Fails when the tracker has no epics. Returns the item.',
      inputSchema: {
        ref: z.string().describe('The item ref'),
        epic: z.string().optional().describe('A ref from list_epics'),
      },
    },
    async ({ ref, epic }) => json(await setEpic(tracker, ref, epic)),
  )
  server.registerTool(
    'create_epic',
    {
      description:
        'Create an epic items can go under; on Jira it is made there. Only an admin or a ' +
        'maintainer. Returns the epic.',
      inputSchema: { title: z.string().describe("The epic's name") },
    },
    async ({ title }) => json(await createEpic(tracker, actor, title)),
  )
  server.registerTool(
    'update_epic',
    {
      description:
        'Change an epic: rename it, on Jira there too, or set its roadmap tag, category or ' +
        'place among the epics of its category. Fields left out stay; null takes a tag or a ' +
        'category off. Only an admin or a maintainer. Returns the epic as the roadmap has it.',
      inputSchema: {
        ref: z.string().describe('A ref from list_epics'),
        title: z.string().optional().describe('The new name'),
        tag: z.string().nullable().optional().describe('A tag from list_roadmap'),
        category: z.string().nullable().optional().describe('A category id from list_roadmap'),
        position: z.number().int().optional().describe('Smallest first within its category'),
      },
    },
    async ({ ref, title, ...placement }) => {
      if (title !== undefined) await renameEpic(tracker, actor, ref, title)
      const placed = Object.fromEntries(
        Object.entries(placement).filter(([, v]) => v !== undefined),
      )
      if (Object.keys(placed).length > 0) await placeEpic({ tracker, store }, actor, ref, placed)
      return json((await readRoadmap(tracker, store)).epics.find((e) => e.ref === ref))
    },
  )
  server.registerTool(
    'list_roadmap',
    {
      description:
        "The board's roadmap: its settings (phase types, tags, the phase type counted at once, " +
        'holidays, categories in order) and every epic in roadmap order with its tag, category ' +
        'and phases, and `progress`: per epic ref that has items, how many are done out of how ' +
        'many, archived ones left out. Days are YYYY-MM-DD, both ends included. On a tracker that holds epic dates ' +
        '(synced, as Jira), an epic with dates there and no phases has a span to give a type with ' +
        'add_phase, and unsynced says what the tracker refused.',
    },
    async () => {
      const [roadmap, progress] = await Promise.all([
        readRoadmap(tracker, store),
        epicProgress(tracker, workflow),
      ])
      return json({ ...roadmap, progress })
    },
  )
  server.registerTool(
    'update_roadmap_settings',
    {
      description:
        "Change the roadmap's settings: phase types, tags, the phase type the bottom row counts, " +
        'holidays, and on a tracker that holds epic categories where it keeps them. Each field ' +
        'given replaces that list whole; fields left out stay. Categories have their own tools. ' +
        'A phase type some phase still is cannot be removed. Only an admin or a maintainer. ' +
        'Returns the settings as saved.',
      inputSchema: {
        phaseTypes: z
          .array(z.object({ id: z.string(), name: z.string(), colour: z.string() }))
          .optional()
          .describe(
            'Every phase type; colour is one of cyan, amber, indigo, emerald, rose, violet, lime, sky',
          ),
        tags: z.array(z.string()).optional().describe('Every tag, such as MVP'),
        counted: z.string().optional().describe('The id of the phase type the bottom row counts'),
        holidays: z
          .array(z.object({ name: z.string(), start: z.string(), end: z.string() }))
          .optional()
          .describe('Every holiday; days are YYYY-MM-DD, both included'),
        categoriesIn: z
          .union([
            z.object({ kind: z.literal('labels'), prefix: z.string() }),
            z.object({ kind: z.literal('components') }),
          ])
          .optional()
          .describe('On Jira: categories as labels with this prefix, or as components'),
      },
    },
    async (patch) => {
      const { settings, version } = await readRoadmap(tracker, store)
      const given = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
      const next = { ...settings, ...given }
      await saveRoadmapSettings({ tracker, store }, actor, version, next)
      return json((await readRoadmap(tracker, store)).settings)
    },
  )
  const phaseFields = {
    type: z.string().describe('A phase type id from list_roadmap'),
    start: z.string().describe('The first day, YYYY-MM-DD'),
    end: z.string().describe('The last day, YYYY-MM-DD'),
  }
  server.registerTool(
    'add_phase',
    {
      description:
        'Add a phase to an epic on the roadmap. Only an admin or a maintainer. Returns the phase.',
      inputSchema: { epic: z.string().describe('A ref from list_epics'), ...phaseFields },
    },
    async ({ epic, ...phase }) => json(await addPhase({ tracker, store }, actor, epic, phase)),
  )
  server.registerTool(
    'update_phase',
    {
      description:
        "Change a phase's type or days; fields left out stay. Only an admin or a maintainer. " +
        'Returns the phase.',
      inputSchema: {
        id: z.string().describe('A phase id from list_roadmap'),
        type: phaseFields.type.optional(),
        start: phaseFields.start.optional(),
        end: phaseFields.end.optional(),
      },
    },
    async ({ id, ...patch }) => json(await updatePhase({ tracker, store }, actor, id, patch)),
  )
  server.registerTool(
    'delete_phase',
    {
      description: 'Remove a phase from the roadmap. Only an admin or a maintainer.',
      inputSchema: { id: z.string().describe('A phase id from list_roadmap') },
    },
    async ({ id }) => {
      await deletePhase({ tracker, store }, actor, id)
      return json({ ok: true })
    },
  )
  server.registerTool(
    'create_category',
    {
      description:
        'Add a category to group epics under on the roadmap, after the others. Only an admin ' +
        'or a maintainer. Returns it with its id.',
      inputSchema: { name: z.string() },
    },
    async ({ name }) => json(await createCategory({ tracker, store }, actor, name)),
  )
  server.registerTool(
    'update_category',
    {
      description:
        'Rename a category, or move it among the categories; fields left out stay. Only an ' +
        'admin or a maintainer. Returns the categories in order.',
      inputSchema: {
        id: z.string().describe('A category id from list_roadmap'),
        name: z.string().optional(),
        position: z.number().int().min(0).optional().describe('Its place, 0 being first'),
      },
    },
    async ({ id, name, position }) => {
      if (name !== undefined) await renameCategory({ tracker, store }, actor, id, name)
      if (position !== undefined) await moveCategory(store, actor, id, position)
      return json((await readRoadmap(tracker, store)).settings.categories)
    },
  )
  server.registerTool(
    'delete_category',
    {
      description: 'Remove a category; its epics are left in none. Only an admin or a maintainer.',
      inputSchema: { id: z.string().describe('A category id from list_roadmap') },
    },
    async ({ id }) => {
      await deleteCategory({ tracker, store }, actor, id)
      return json({ ok: true })
    },
  )
  server.registerTool(
    'delete_epic',
    {
      description:
        'Delete an epic, on Jira there too; its items are left under no epic. Only an admin ' +
        'or a maintainer.',
      inputSchema: { ref: z.string().describe('A ref from list_epics') },
    },
    async ({ ref }) => {
      await deleteEpic({ tracker, store }, actor, ref)
      return json({ ok: true })
    },
  )
  server.registerTool(
    'delete_item',
    {
      description:
        'Delete an item with all its tasks, comments and attachments. Cannot be undone. Fails ' +
        'while an agent works on it: stop_run first.',
      inputSchema: { ref: z.string().describe('The item ref') },
    },
    async ({ ref }) => {
      await deleteItem({ tracker, store }, ref)
      return json({ deleted: ref })
    },
  )
  server.registerTool(
    'get_task',
    {
      description:
        'Read one task: its fields (body is markdown, `parent` is its item), blockedBy (the ' +
        'tasks of the same item it waits for), and its comments oldest first. Comments by the ' +
        'engine say why the engine or an agent moved it. `runs` are the agent runs a dispatch ' +
        'rule started on it, newest first. `version` is what update_task needs.',
      inputSchema: { ref: z.string().describe('The task ref, e.g. TSK-13') },
    },
    async ({ ref }) => json(await getTask(tracker, store, ref)),
  )
  server.registerTool(
    'move_task',
    {
      description:
        'Move a task as a person: take it over (to-do or in-progress to manual), hand it back ' +
        '(manual to to-do), finish it by hand (manual to done), or undo a done (done to to-do ' +
        'or manual, only while no agent works on its item). Nothing else. Each move leaves a ' +
        'line in its comments. Taking over a task an agent is on stops it from being dispatched again, ' +
        'but the agent may still finish it. `from` is the status you last saw it in; if it moved ' +
        'since, the call fails and says where it is now. Returns the moved task.',
      inputSchema: {
        ref: z.string().describe('The task ref'),
        from: z.string().describe('Logical task status it is in now, e.g. manual'),
        to: z.string().describe('manual, to-do or done'),
      },
    },
    async (input) => json(await moveTask({ tracker, store }, input)),
  )
  server.registerTool(
    'update_task',
    {
      description:
        `Change a task's title and/or body, ${noAgent}. Pass the ` +
        'version from get_task; if someone changed the task since, the call fails and returns ' +
        'it as it is now. Returns the updated task.',
      inputSchema: {
        ref: z.string(),
        version: z.string().describe('The version get_task returned'),
        title: z.string().optional(),
        body: z.string().optional().describe('Markdown'),
        sections: SECTIONS,
      },
    },
    async ({ ref, version, title, body, sections }) =>
      json(
        await updateTask(
          { tracker, store },
          {
            ref,
            expectedVersion: version,
            ...(title === undefined ? {} : { title }),
            ...(body === undefined ? {} : { body }),
            ...(sections === undefined ? {} : { sections }),
          },
        ),
      ),
  )
  server.registerTool(
    'create_task',
    {
      description:
        `Add a task to an item, ${noAgent}. to-do is for an agent to do, ` +
        'manual for a person. Returns the task.',
      inputSchema: {
        item: z.string(),
        title: z.string(),
        body: z.string().optional().describe('Markdown'),
        status: z.enum(['to-do', 'manual']),
      },
    },
    async ({ item, title, body, status }) =>
      json(
        await addTask({ tracker, store }, item, { title, body: body ?? '', status, blockedBy: [] }),
      ),
  )
  server.registerTool(
    'delete_task',
    {
      description:
        `Delete a task, ${noAgent}. Its comments go with it, and ` +
        'tasks that waited for it no longer do. Cannot be undone.',
      inputSchema: { ref: z.string() },
    },
    async ({ ref }) => {
      await deleteTask({ tracker, store }, ref)
      return json({ deleted: ref })
    },
  )
  server.registerTool(
    'add_comment',
    {
      description: 'Comment on an item or a task as the user. Markdown. Returns the comment.',
      inputSchema: { ref: z.string(), body: z.string() },
    },
    async ({ ref, body }) => json(await addComment(tracker, { ref, body })),
  )
  server.registerTool(
    'delete_comment',
    {
      description:
        "Delete a comment on an item or a task. Only the user's own notes can be deleted, never " +
        "an agent's or the engine's. Cannot be undone; leaves a line saying a comment was deleted.",
      inputSchema: { ref: z.string(), id: z.string().describe('The comment id') },
    },
    async ({ ref, id }) => {
      await deleteComment(tracker, { ref, id, by: actor.displayName })
      return json({ deleted: id })
    },
  )
  server.registerTool(
    'add_attachment',
    {
      description:
        'Attach a file to an item (10 MB at most). To show an image in the body, put ' +
        '![name](attachment:<returned id>) in it with update_item. Returns the attachment.',
      inputSchema: {
        ref: z.string(),
        filename: z.string(),
        mimeType: z.string().describe('e.g. image/png'),
        base64: z.string().describe('The file content, base64'),
      },
    },
    async ({ ref, filename, mimeType, base64 }) =>
      json(
        await addAttachment(tracker, ref, {
          filename,
          mimeType,
          data: new Uint8Array(Buffer.from(base64, 'base64')),
        }),
      ),
  )
  server.registerTool(
    'delete_attachment',
    {
      description:
        "Delete an item's attachment. Cannot be undone. Fails while the body still shows it: " +
        'take the ![...](attachment:<id>) out with update_item first.',
      inputSchema: { ref: z.string(), id: z.string().describe('The attachment id') },
    },
    async ({ ref, id }) => {
      await deleteAttachment(tracker, ref, id)
      return json({ deleted: id })
    },
  )
  server.registerTool(
    'get_attachment',
    {
      description: "Read an item's attachment. Images come back as images; other files as base64.",
      inputSchema: { ref: z.string(), id: z.string() },
    },
    async ({ ref, id }) => {
      const { attachment, data } = await tracker.readAttachment(ref, id)
      const base64 = Buffer.from(data).toString('base64')
      return attachment.mimeType.startsWith('image/')
        ? { content: [{ type: 'image', data: base64, mimeType: attachment.mimeType }] }
        : {
            content: [
              { type: 'text', text: JSON.stringify(attachment) },
              {
                type: 'resource',
                resource: {
                  uri: `attachment:${attachment.id}`,
                  mimeType: attachment.mimeType,
                  blob: base64,
                },
              },
            ],
          }
    },
  )
  server.registerTool(
    'get_flow',
    {
      description:
        "This board's flow as its settings page shows it: workflow (the stations in board " +
        'order, each with id, name, key on the tracker, colour (the badge it wears on the ' +
        `board: one of ${STATION_COLOURS.join(', ')}; one saved without it takes one no other ` +
        'station wears), staleAfterDays (a whole number of working days after which an item still ' +
        'there is flagged on the board; left out, never) and the outcomes a person can send an ' +
        'item to; roles: entry, failure, done) and rules (which agent works on which station, ' +
        'its prompt, outcomes and attempts), and version. trackerStatuses: the statuses the ' +
        'tracker has for items and for tasks, each with the key a station or task status is ' +
        'set to, its name there, its board column, and missingOn, the item types that cannot ' +
        'be in it; null when a station is its own status. unmatched: the stations and task ' +
        'statuses whose key is none of those. While there are any no agent starts, and cards ' +
        'in a status nothing is keyed to show in the entry station. Change it with ' +
        'update_flow. Only an admin or a maintainer.',
      inputSchema: {},
    },
    async () => {
      assertEditsFlow(actor)
      return json({
        ...flow.saved(),
        trackerStatuses: await trackerStatuses(tracker),
        unmatched: flow.unmatched,
      })
    },
  )
  server.registerTool(
    'list_approvals',
    {
      description:
        'List the calls agents are waiting on a person for: which run and item, the tool and ' +
        'what it would run. Each waits until answered with approve_permission or ' +
        'deny_permission, or until its run ends.',
    },
    async () => json(approvals.pending(board.id)),
  )
  server.registerTool(
    'approve_permission',
    {
      description:
        'Let an agent make the call it is waiting on, from list_approvals; it carries on from ' +
        'there. always: also add it to the agent so it is not asked again (admin only). Only ' +
        'approve what the user said to approve.',
      inputSchema: {
        id: z.string().describe('The request id from list_approvals'),
        always: z.boolean().optional(),
      },
    },
    async ({ id, always }) =>
      json(
        await approvals.answer(
          actor,
          id,
          always === true ? 'allow-always' : 'allow',
          (b) => b === board.id,
        ),
      ),
  )
  server.registerTool(
    'deny_permission',
    {
      description:
        'Refuse an agent the call it is waiting on, from list_approvals. It is told not to try ' +
        'another way and to ask on the item instead.',
      inputSchema: { id: z.string().describe('The request id from list_approvals') },
    },
    async ({ id }) => json(await approvals.answer(actor, id, 'deny', (b) => b === board.id)),
  )
  if (settings !== undefined)
    registerSettingsTools(server, { ...settings, tracker, store, flow, actor })
  return server
}
