import {
  ACCESS_LEVELS,
  addAccounts,
  assertEditsInstance,
  deleteAccount,
  InvalidInput,
  listAccounts,
  pushStatuses,
  setAccess,
  setDisabled,
  type Account,
  type Access,
  type AuthPort,
  type OptionField,
  type StorePort,
  type TrackerPort,
} from '@souzu/core'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { json } from './tool-result'
import { checkAgents, type LiveAgents } from './agent-settings'
import type { LiveAssistant } from './assistant'
import type { LiveBoards } from './boards'
import type { LiveFlow } from './flow'
import { getPath, secretKeys } from './options-form'
import { fetchRepos, reposView, type LiveRepos } from './repos'
import type { SettingsIO } from './settings-export'
import type { StoreSettings } from './store-settings'
import type { LiveTracker } from './tracker-settings'

// The settings pages as tools (D213): whatever an admin sets up on the board, the user MCP sets
// up too, through what the page calls. A secret never passes through a conversation, where it
// would stay in the AI's own log: these tools never answer one and refuse one given.

export interface SettingsDeps {
  instance: {
    saved(): { version?: number; value: unknown }
    // The General page's save, with what follows it on the boards.
    save(actor: Account, expected: number | undefined, raw: unknown): Promise<number | undefined>
  }
  trackerSettings: Pick<
    LiveTracker,
    'every' | 'view' | 'plugins' | 'form' | 'save' | 'planning' | 'savePlanning' | 'choices'
  >
  // What the Workflow page lists against the tracker: statuses it lacks, moves it refuses.
  checkFlow: (actor: Account) => Promise<unknown>
  // Every saved version of this board's flow, newest first, with what each changed.
  flowHistory: (actor: Account) => Promise<unknown>
  storeSettings: StoreSettings
  agentSettings: LiveAgents
  repos?: LiveRepos
  assistant?: LiveAssistant
  boards: LiveBoards
  settingsIO?: SettingsIO
  // Unset: nobody signs in, so there are no accounts to manage.
  auth?: AuthPort
}

// The tools here that only read.
export const SETTINGS_READS: readonly string[] = [
  'check_flow',
  'get_flow_history',
  'check_agents',
  'list_choices',
  'get_general',
  'get_tracker',
  'get_planning',
  'get_store',
  'get_agents',
  'get_repos',
  'get_assistant',
  'list_accounts',
  'export_settings',
]

// The tools here that change what an admin sets up.
export const SETTINGS_WRITES: ReadonlySet<string> = new Set([
  'update_flow',
  'update_general',
  'update_tracker',
  'update_planning',
  'update_store',
  'update_agents',
  'update_repos',
  'update_assistant',
  'update_boards',
  'add_accounts',
  // It fetches what the agent's runner runs.
  'update_agent_plugins',
  'update_account',
  'import_settings',
])

const options = z.record(z.string(), z.unknown())

// The version the change was made on, as its get_ tool answered it: a save on a newer one is
// refused rather than written over it, e.g. someone saved the page while the card waited.
const version = z
  .number()
  .optional()
  .describe('The version from the get_ tool; leave out only when it answered none')

const asRaw = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

// A secret field filled in: it would go through the conversation into the AI's log.
function refuseSecrets(fields: OptionField[], given: unknown, where: string, page: string): void {
  const raw = asRaw(given)
  const filled = secretKeys({ fields }, raw).filter((key) => {
    const v = getPath(raw, key)
    return typeof v === 'string' && v !== ''
  })
  if (filled.length > 0)
    throw new InvalidInput(
      `${where}${filled.join(', ')} is a secret, which never goes through a conversation: send it ` +
        `empty to keep the one set, and ask the person to fill it in on the ${page} page`,
    )
}

const SECRETS_NOTE =
  'Secrets are never shown, only which are set (secretsSet); send one as an empty string to ' +
  'keep it. Never send a secret: ask the person to fill it in on the settings page.'

export function registerSettingsTools(
  server: McpServer,
  deps: SettingsDeps & { tracker: TrackerPort; store: StorePort; flow: LiveFlow; actor: Account },
): void {
  const { tracker, store, flow, actor, instance, trackerSettings, storeSettings, agentSettings } =
    deps
  const { repos, assistant, boards, settingsIO, auth, checkFlow, flowHistory } = deps

  server.registerTool(
    'update_flow',
    {
      description:
        "Replace this board's flow: the whole flow as get_flow returns it under flow, with " +
        'your changes in it. On a tracker with statuses of its own, give every station a key ' +
        'from trackerStatuses of get_flow; one left out is keyed by its id, which such a ' +
        'tracker does not know. Several stations may share a key. Only an admin or a ' +
        'maintainer. Returns the version saved, and unmatched: what is still keyed to nothing ' +
        'there, so that no agent starts.',
      inputSchema: { flow: options.describe('The whole flow: workflow and rules'), version },
    },
    async ({ flow: raw, version: expected }) => {
      const saved = await flow.save({ tracker: trackerSettings.every, store }, actor, expected, raw)
      return json({ version: saved.version, unmatched: flow.unmatched })
    },
  )
  server.registerTool(
    'check_flow',
    {
      description:
        "Check this board's flow against the tracker, as the Workflow page does: statuses the " +
        'tracker lacks, moves its workflow refuses, statuses its board has no column for. The ' +
        'engine starts nothing while a station is keyed to a status the tracker lacks. Only an ' +
        'admin or a maintainer.',
      inputSchema: {},
    },
    async () => json({ findings: await checkFlow(actor) }),
  )
  server.registerTool(
    'get_flow_history',
    {
      description:
        "Every saved version of this board's flow, newest first: who saved it, when, and what it " +
        'changed from the one before. Only an admin or a maintainer.',
      inputSchema: {},
    },
    async () => json(await flowHistory(actor)),
  )
  server.registerTool(
    'push_statuses',
    {
      description:
        "Make the tracker's own statuses match the stations: each station and task status " +
        'with id, name and its key on the tracker if it has one. Without apply it only answers ' +
        "what would change; apply: true changes the tracker's workflow. Only an admin.",
      inputSchema: {
        stations: z.array(
          z.object({ id: z.string(), name: z.string(), key: z.string().optional() }),
        ),
        tasks: z
          .array(z.object({ id: z.string(), name: z.string(), key: z.string().optional() }))
          .optional(),
        entry: z.string().describe('The id of the entry station'),
        done: z.string().optional().describe('The id of the done station'),
        apply: z.boolean().optional(),
      },
    },
    async ({ stations, tasks, entry, done, apply }) => {
      assertEditsInstance(actor)
      const named = ({ key, ...s }: { id: string; name: string; key?: string | undefined }) => ({
        ...s,
        ...(key === undefined || key === '' ? {} : { key }),
      })
      return json(
        await pushStatuses(
          tracker,
          {
            stations: stations.map(named),
            tasks: (tasks ?? []).map(named),
            entry,
            ...(done === undefined ? {} : { done }),
          },
          apply !== true,
        ),
      )
    },
  )

  server.registerTool(
    'get_general',
    {
      description:
        "The General page: how often the engine polls and the instance's limits, and version. " +
        'Only an admin.',
      inputSchema: {},
    },
    async () => {
      assertEditsInstance(actor)
      return json(instance.saved())
    },
  )
  server.registerTool(
    'update_general',
    {
      description:
        'Replace the General settings: the whole value as get_general returns it, with your ' +
        'changes in it. Only an admin. Returns the version saved.',
      inputSchema: { value: options.describe('{ poll: { intervalSeconds }, limits }'), version },
    },
    async ({ value, version: expected }) =>
      json({ version: await instance.save(actor, expected, value) }),
  )

  server.registerTool(
    'get_tracker',
    {
      description:
        "This board's tracker: its plugin, options, the fields of its form, " +
        `version, and the tracker plugins there are. ${SECRETS_NOTE} Only an admin.`,
      inputSchema: {},
    },
    async () => {
      assertEditsInstance(actor)
      return json({ ...(await trackerSettings.view()), plugins: trackerSettings.plugins() })
    },
  )
  server.registerTool(
    'update_tracker',
    {
      description:
        "Change this board's tracker: the plugin and all its options, as get_tracker returns " +
        `them with your changes. Another tracker or project needs an empty board; which issue ` +
        'types are items can change while every item on the board stays on it. Stations are ' +
        'then matched to its statuses by name: unmatched is what was left, which update_flow ' +
        'keys, and paused says whether the engine waits for resume_engine, as it does when all ' +
        `matched. ${SECRETS_NOTE} Only an admin. Returns the version saved with both.`,
      inputSchema: {
        plugin: z.string(),
        options,
        version,
      },
    },
    async ({ plugin, options: given, version: expected }) => {
      assertEditsInstance(actor)
      refuseSecrets((await trackerSettings.form(plugin)).fields, given, '', 'Tracker')
      return json({
        version: await trackerSettings.save(actor, expected, plugin, given),
        unmatched: flow.unmatched,
        paused: await store.isPaused(),
      })
    },
  )

  server.registerTool(
    'get_planning',
    {
      description:
        'How this board plans its items: sprintWeeks, how long a sprint is offered to run, left ' +
        'out when it runs none; estimates, the scale items are estimated on; acceptanceCriteria; ' +
        "and version. localSprints and localCriteria say whether those two are souzu's to set: " +
        'Jira runs its own sprints, and its text fields are picked in update_tracker’s ' +
        'options.paragraphFields. takesEstimates is false when the Jira board has estimation ' +
        'off. Only an admin.',
      inputSchema: {},
    },
    async () => {
      assertEditsInstance(actor)
      return json(await trackerSettings.planning())
    },
  )
  server.registerTool(
    'update_planning',
    {
      description:
        'Change how this board plans its items. Only what is given changes. The cards stay ' +
        'where they are when sprints go on or off. Only an admin. Returns the version saved.',
      inputSchema: {
        sprintWeeks: z
          .number()
          .nullable()
          .optional()
          .describe("The length of souzu's own sprints, 1 to 8; null runs none, a backlog only"),
        acceptanceCriteria: z
          .boolean()
          .optional()
          .describe(
            'Items get acceptance criteria apart from the body. Turned off, what was written ' +
              'stays kept',
          ),
        estimates: z
          .union([
            z.enum(['points', 'sizes', 'off']),
            z.array(z.object({ label: z.string(), points: z.number() })),
          ])
          .optional()
          .describe(
            'points is 1, 2, 3, 5, 8, 13, the default; sizes is XS=1, S=2, M=3, L=5, XL=8; a ' +
              'list is a scale of your own; off hides them. Points are what is kept, and what ' +
              'Jira gets, so changing the scale loses nothing',
          ),
        version,
      },
    },
    async ({ version: expected, ...changes }) =>
      json({ version: await trackerSettings.savePlanning(actor, expected, changes) }),
  )

  server.registerTool(
    'get_store',
    {
      description:
        'The store the engine runs on: its plugin, options, the fields of its form, and the ' +
        `store plugins there are. ${SECRETS_NOTE} Only an admin.`,
      inputSchema: {},
    },
    async () =>
      json({ ...(await storeSettings.view(actor)), plugins: storeSettings.plugins(actor) }),
  )
  server.registerTool(
    'update_store',
    {
      description:
        'Move the engine to another store: nothing moves over, and the engine starts again on ' +
        `it. ${SECRETS_NOTE} Only an admin.`,
      inputSchema: { plugin: z.string(), options },
    },
    async ({ plugin, options: given }) => {
      refuseSecrets((await storeSettings.form(actor, plugin)).fields, given, '', 'Store')
      return json(await storeSettings.save(actor, plugin, given))
    },
  )

  server.registerTool(
    'get_agents',
    {
      description:
        'The agents rules pick from: each with its runner plugin, options and the fields of ' +
        `its form, and version. ${SECRETS_NOTE} Only an admin.`,
      inputSchema: {},
    },
    async () => {
      assertEditsInstance(actor)
      return json(await agentSettings.view())
    },
  )
  server.registerTool(
    'update_agents',
    {
      description:
        'Replace the agents: every agent by name, each { plugin, options }; one left out is ' +
        `removed. ${SECRETS_NOTE} Only an admin. Returns the version saved and what the check ` +
        'of each agent found.',
      inputSchema: {
        agents: z.record(z.string(), z.object({ plugin: z.string(), options: options.optional() })),
        version,
      },
    },
    async ({ agents, version: expected }) => {
      assertEditsInstance(actor)
      for (const [name, agent] of Object.entries(agents))
        refuseSecrets(
          (await agentSettings.form(agent.plugin)).fields,
          agent.options,
          `agent ${name}: `,
          'Agents',
        )
      const saved = await agentSettings.save(actor, expected, agents)
      return json({ version: saved, ...(await checkAgents(agentSettings, actor)) })
    },
  )

  server.registerTool(
    'check_agents',
    {
      description:
        'Check every agent as the Agents page does: its CLI is there and signed in, and each MCP ' +
        'server it uses connects. Rules on an agent with an error start nothing until a check ' +
        'passes. May take a while. Only an admin.',
      inputSchema: {},
    },
    async () => json(await checkAgents(agentSettings, actor)),
  )
  server.registerTool(
    'update_agent_plugins',
    {
      description:
        "Fetch an agent's plugins again now rather than at the next hourly look, and answer the " +
        'commit each is on. source: only that plugin source. Only an admin.',
      inputSchema: {
        name: z.string().describe('The agent, from get_agents'),
        source: z.string().optional(),
      },
    },
    async ({ name, source }) =>
      json({ fetched: await agentSettings.updatePlugins(actor, name, source) }),
  )
  server.registerTool(
    'list_choices',
    {
      description:
        'The values a select field of a tracker or runner form takes, looked up from what is ' +
        'filled in so far, e.g. the Jira projects once the site and account are in. Use them ' +
        'for update_tracker or update_agents. form: tracker or agent; plugin and options as ' +
        'for those tools. Only an admin.',
      inputSchema: {
        form: z.enum(['tracker', 'agent']),
        plugin: z.string(),
        options,
      },
    },
    async ({ form, plugin, options: given }) => {
      // Looked up from what is filled in, so a secret given here would pass through too.
      refuseSecrets(
        (form === 'tracker' ? await trackerSettings.form(plugin) : await agentSettings.form(plugin))
          .fields,
        given,
        '',
        form === 'tracker' ? 'Tracker' : 'Agents',
      )
      return json(
        form === 'tracker'
          ? await trackerSettings.choices(actor, plugin, given)
          : await agentSettings.choices(actor, plugin, given),
      )
    },
  )

  server.registerTool(
    'get_repos',
    {
      description:
        'The repositories agents work in, and the names of the SSH keys they reach them with ' +
        '(never a key itself), and version. Only an admin.',
      inputSchema: {},
    },
    async () => json(reposView(repos, actor)),
  )
  server.registerTool(
    'update_repos',
    {
      description:
        'Replace the repositories: keys maps each SSH key name kept to an empty string (a ' +
        'name left out is removed); repos maps each name to its settings as get_repos returns ' +
        'them. A new key is pasted by the person on the Repositories page, never sent here. ' +
        'Only an admin. Returns the repositories as fetched.',
      inputSchema: { keys: z.record(z.string(), z.string()), repos: options, version },
    },
    async ({ keys, repos: given, version: expected }) => {
      if (repos === undefined) throw new InvalidInput('this engine keeps no repositories')
      const pasted = Object.entries(keys).filter(([, key]) => key.trim() !== '')
      if (pasted.length > 0)
        throw new InvalidInput(
          `${pasted.map(([name]) => name).join(', ')}: an SSH key never goes through a ` +
            'conversation: send it empty to keep it, and ask the person to paste a new one on ' +
            'the Repositories page',
        )
      await repos.save(actor, expected, { keys, repos: given })
      return json(repos.view())
    },
  )
  server.registerTool(
    'fetch_repos',
    {
      description:
        'Fetch every repository now rather than on the next round, and answer them as get_repos ' +
        'does, with which one could not be reached. Only an admin.',
      inputSchema: {},
    },
    async () => json(await fetchRepos(repos, actor)),
  )

  server.registerTool(
    'get_assistant',
    {
      description:
        "The assistant's settings: which agent holds the conversation, its prompt (left out: " +
        'defaultPrompt), the agents that can, and version. Only an admin.',
      inputSchema: {},
    },
    async () => {
      assertEditsInstance(actor)
      return json(await assistant?.view(actor))
    },
  )
  server.registerTool(
    'update_assistant',
    {
      description:
        "Change the assistant's settings: agent and prompt, each left out goes back to the " +
        'default. Only an admin. Returns the version saved.',
      inputSchema: { agent: z.string().optional(), prompt: z.string().optional(), version },
    },
    async ({ version: expected, ...settings }) => {
      if (assistant === undefined) throw new InvalidInput('no assistant here')
      return json({ version: await assistant.save(actor, expected, settings) })
    },
  )

  server.registerTool(
    'update_boards',
    {
      description:
        'Replace the list of boards: every board as list_boards returns it, { id, name, ' +
        'people? } (people: the userIds who see it besides the admins; left out, everyone). A ' +
        'board without an id is new; one left out is removed. Only an admin.',
      inputSchema: {
        boards: z.array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            people: z.array(z.string()).optional(),
          }),
        ),
        version: version.describe('The version from list_boards; leave out only when it has none'),
      },
    },
    async ({ boards: given, version: expected }) =>
      json({ version: await boards.save(actor, expected, given) }),
  )

  server.registerTool(
    'list_accounts',
    {
      description:
        'Everyone who can sign in: userId, username, access and whether disabled. Only an admin.',
      inputSchema: {},
    },
    async () => json(await listAccounts(store, actor)),
  )
  if (auth !== undefined) {
    const access = z.enum(ACCESS_LEVELS as unknown as [Access, ...Access[]])
    server.registerTool(
      'add_accounts',
      {
        description:
          'Let people from the outside system that signs people in onto the board, by ' +
          'username. Where souzu keeps the passwords itself, an account is added on the ' +
          'Accounts page instead, since a password never goes through a conversation. Only an ' +
          'admin.',
        inputSchema: { usernames: z.array(z.string()), access: access.optional() },
      },
      async ({ usernames, access: given }) =>
        json(await addAccounts({ auth, store }, actor, usernames, given ?? 'member')),
    )
    server.registerTool(
      'update_account',
      {
        description:
          "Change an account's access, or disable or enable it. Passwords are reset on the " +
          'Accounts page. Only an admin.',
        inputSchema: {
          userId: z.string().describe('From list_accounts'),
          access: access.optional(),
          disabled: z.boolean().optional(),
        },
      },
      async ({ userId, access: given, disabled }) => {
        if (given === undefined && disabled === undefined)
          throw new InvalidInput('change access or disabled')
        let account: Account | undefined
        if (given !== undefined) account = await setAccess(store, actor, userId, given)
        if (disabled !== undefined) account = await setDisabled(store, actor, userId, disabled)
        return json(account)
      },
    )
    server.registerTool(
      'delete_account',
      {
        description: 'Delete an account. Only an admin.',
        inputSchema: { userId: z.string().describe('From list_accounts') },
      },
      async ({ userId }) => {
        await deleteAccount(store, actor, userId)
        return json({ ok: true })
      },
    )
  }

  if (settingsIO !== undefined) {
    server.registerTool(
      'export_settings',
      {
        description:
          'The settings as a file another engine can import: the parts picked, or every part ' +
          'when picks is left out. Never holds a secret. Only an admin.',
        inputSchema: { picks: z.array(z.string()).optional() },
      },
      async ({ picks }) => {
        assertEditsInstance(actor)
        return json({ parts: await settingsIO.exportParts(), file: await settingsIO.export(picks) })
      },
    )
    server.registerTool(
      'import_settings',
      {
        description:
          'Write the parts picked from a settings file over this engine, which then starts ' +
          "again on them. into maps the file's boards to boards here. A secret the file needs " +
          'keeps the value this engine has. With none here, an agent or tracker that cannot run ' +
          'without it is refused and nothing is written: write it as ${VAR}, read from this ' +
          "engine's environment, or have the person import the file on the board, where it can " +
          'be typed. Only an admin.',
        inputSchema: {
          file: options,
          picks: z.array(z.string()),
          into: z.record(z.string(), z.string()).optional(),
        },
      },
      async ({ file, picks, into }) => {
        assertEditsInstance(actor)
        return json(await settingsIO.apply(actor, file, picks, {}, into ?? {}, false))
      },
    )
  }
}
