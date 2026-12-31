import { DEFAULT_ROADMAP, scopedStore, type Account, type StorePort } from '@souzu/core'
import { createSqliteStore, migrate, openDatabase, STORE_MIGRATIONS } from '@souzu/sqlite'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { readAgentSettings } from './agent-settings'
import { configFileIn } from './config'
import { defaultFlow } from './flow'
import { readRepoSettings } from './repos'
import { loadSecrets, type Secrets } from './secrets'
import {
  applyImport,
  exportParts,
  exportSettings,
  isFresh,
  previewImport,
  type ImportDeps,
  type SettingsExport,
} from './settings-export'
import { readTrackerSettings } from './tracker-settings'

const admin: Account = {
  userId: 'u1',
  username: 'eli',
  displayName: 'Eli',
  access: 'admin',
  disabled: false,
  createdAt: '2026-12-14T00:00:00.000Z',
}

// A tracker plugin with a required secret, picked from the config folder; the import only
// reads its form, opening it is the probe's job.
const MEM_TRACKER = `export default {
  name: 'mem-tracker',
  apiVersion: 1,
  tracker: () => ({}),
  forms: {
    tracker: {
      fields: [
        { key: 'site', label: 'Site', type: 'text', required: true },
        { key: 'token', label: 'Token', type: 'secret', required: true },
      ],
    },
  },
}
`
const TRACKER = './mem-tracker.mjs'
const PEM = '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----'
const STORE_PLUGIN = '@souzu/sqlite'

interface Instance {
  store: StorePort
  secrets: Secrets
  deps: ImportDeps
  probed: string[]
}

function instance(opts: { running?: boolean; probe?: string } = {}): Instance {
  const dir = mkdtempSync(join(tmpdir(), 'souzu-export-'))
  writeFileSync(configFileIn(dir), `{ "dataDir": "." }\n`)
  writeFileSync(join(dir, 'mem-tracker.mjs'), MEM_TRACKER)
  const db = openDatabase(':memory:')
  migrate(db, STORE_MIGRATIONS)
  const sqlite = createSqliteStore(db, { now: () => new Date() })
  const store: StorePort = opts.running
    ? { ...sqlite, liveRuns: async () => [{} as Awaited<ReturnType<StorePort['liveRuns']>>[0]] }
    : sqlite
  const secrets = loadSecrets(dir)
  const probed: string[] = []
  return {
    store,
    secrets,
    probed,
    deps: {
      store,
      secrets,
      clock: { now: () => new Date() },
      configDir: dir,
      dataDir: dir,
      storePlugin: STORE_PLUGIN,
      probeTracker: async (board) => {
        probed.push(board)
        return opts.probe
      },
    },
  }
}

// An instance someone has set up: agents with secrets, a tracker with a token, a deploy key.
async function setUp(i: Instance): Promise<void> {
  const seal = (v: string) => i.secrets.seal(v)
  await i.store.saveSettings(
    'agents',
    undefined,
    {
      claude: {
        plugin: '@souzu/claude-cli',
        options: {
          permissions: 'allowlist',
          auth: 'api-key',
          env: { ANTHROPIC_API_KEY: seal('sk-1'), GITHUB_TOKEN: seal('gh-1') },
        },
      },
      fake: { plugin: '@souzu/fake-runner', options: { seconds: 0 } },
    },
    'Eli',
  )
  await i.store.saveSettings('instance', undefined, { poll: { intervalSeconds: 7 } }, 'Eli')
  await i.store.saveSettings(
    'assistant',
    undefined,
    { agent: 'claude', prompt: 'Be brief.' },
    'Eli',
  )
  await i.store.saveSettings(
    'repos',
    undefined,
    {
      keys: { deploy: seal(PEM) },
      repos: { app: { url: 'git@github.com:acme/app.git', key: 'deploy' } },
    },
    'Eli',
  )
  const main = scopedStore(i.store, 'main')
  await main.saveSettings(
    'tracker',
    undefined,
    { plugin: TRACKER, options: { site: 'acme', token: seal('t-1') } },
    'Eli',
  )
  await main.saveSettings('flow', undefined, defaultFlow('fake'), 'Eli')
}

const exportDeps = (i: Instance) => ({
  store: i.store,
  secrets: i.secrets,
  configDir: i.deps.configDir,
  storePlugin: STORE_PLUGIN,
})

const exported = (i: Instance, picks?: string[]): Promise<SettingsExport> =>
  exportSettings(exportDeps(i), picks)

const everything = (file: SettingsExport): string[] => [
  'instance',
  'assistant',
  'agents',
  'repos',
  'boards',
  ...Object.keys(file.flows ?? {}).map((id) => `flow@${id}`),
  ...Object.keys(file.trackers ?? {}).map((id) => `tracker@${id}`),
]

const trackerOf = async (i: Instance) =>
  (
    await readTrackerSettings(
      scopedStore(i.store, 'main'),
      i.secrets,
      i.deps.configDir,
      STORE_PLUGIN,
    )
  ).settings

afterEach(() => {
  delete process.env['MEM_TOKEN']
})

describe('the settings export', () => {
  it('carries every setting with its secrets blank, the names under Environment kept', async () => {
    const from = instance()
    await setUp(from)
    await from.store.createAccount({
      username: 'eli',
      displayName: 'Eli',
      access: 'admin',
    })
    const file = await exported(from)
    const text = JSON.stringify(file)
    for (const secret of ['sk-1', 'gh-1', 't-1', 'PRIVATE KEY', 'enc:v1:'])
      expect(text).not.toContain(secret)
    expect(text).not.toContain('"username"')
    expect(file.agents?.['claude']?.options).toEqual({
      permissions: 'allowlist',
      auth: 'api-key',
      env: { ANTHROPIC_API_KEY: '', GITHUB_TOKEN: '' },
    })
    expect(file.boards).toEqual([{ id: 'main', name: 'Main' }])
    expect(file.flows).toEqual({ main: { name: 'Main', flow: defaultFlow('fake') } })
    expect(file.trackers).toEqual({
      main: { name: 'Main', plugin: TRACKER, options: { site: 'acme', token: '' } },
    })
    expect(file.repos).toEqual({
      keys: { deploy: '' },
      repos: { app: { url: 'git@github.com:acme/app.git', key: 'deploy' } },
    })
    expect(file.instance).toEqual({ poll: { intervalSeconds: 7 } })
    expect(file.assistant).toEqual({ agent: 'claude', prompt: 'Be brief.' })
    expect(file.plugins).toEqual(['@souzu/claude-cli', '@souzu/fake-runner', TRACKER])
  })

  it('sets up a fresh instance with the secrets typed on import', async () => {
    const from = instance()
    await setUp(from)
    const file = await exported(from)
    const to = instance()
    const preview = await previewImport(to.deps, file)
    expect(preview.fresh).toBe(true)
    expect(preview.missing).toEqual([])
    expect(preview.secrets.map(({ id, required, kept }) => ({ id, required, kept }))).toEqual([
      { id: 'agents:claude:env.ANTHROPIC_API_KEY', required: false, kept: false },
      { id: 'agents:claude:env.GITHUB_TOKEN', required: false, kept: false },
      { id: 'repos:deploy', required: true, kept: false },
      { id: 'tracker@main:token', required: true, kept: false },
    ])
    const { written } = await applyImport(to.deps, admin, file, everything(file), {
      'agents:claude:env.ANTHROPIC_API_KEY': 'sk-2',
      'repos:deploy': PEM,
      'tracker@main:token': 't-2',
    })
    expect(written).toEqual([
      'agents',
      'instance',
      'assistant',
      'repos',
      'boards',
      'tracker@main',
      'flow@main',
    ])
    expect((await to.store.latestSettings('assistant'))?.value).toEqual({
      agent: 'claude',
      prompt: 'Be brief.',
    })
    expect(to.probed).toEqual(['main'])
    expect(await trackerOf(to)).toEqual({
      plugin: TRACKER,
      options: { site: 'acme', token: 't-2' },
    })
    const agents = (await readAgentSettings(to.store, to.secrets, to.deps.configDir)).settings
    // The one left blank is not carried as an empty variable.
    expect(agents['claude']?.options).toEqual({
      permissions: 'allowlist',
      auth: 'api-key',
      env: { ANTHROPIC_API_KEY: 'sk-2' },
    })
    expect((await readRepoSettings(to.store, to.secrets)).settings.keys['deploy']).toBe(PEM)
    expect((await to.store.latestSettings('instance'))?.value).toEqual({
      poll: { intervalSeconds: 7 },
    })
    expect((await scopedStore(to.store, 'main').latestSettings('flow'))?.savedBy).toBe('Eli')
    expect(await isFresh(to.store)).toBe(false)
  })

  it('writes nothing when a required secret is missing', async () => {
    const from = instance()
    await setUp(from)
    const file = await exported(from)
    const to = instance()
    await expect(
      applyImport(to.deps, admin, file, everything(file), { 'repos:deploy': PEM }),
    ).rejects.toThrow('Main tracker: Token is required')
    expect(await to.store.latestSettings('agents')).toBeUndefined()
    expect(await isFresh(to.store)).toBe(true)
  })

  it("keeps this instance's secrets for the same plugin, and reads ${VAR} from the environment", async () => {
    const i = instance()
    await setUp(i)
    const file = await exported(i)
    await applyImport(i.deps, admin, file, ['tracker@main', 'repos'], {})
    expect((await trackerOf(i)).options['token']).toBe('t-1')
    expect((await readRepoSettings(i.store, i.secrets)).settings.keys['deploy']).toBe(PEM)

    process.env['MEM_TOKEN'] = 't-env'
    const withVar = structuredClone(file)
    withVar.trackers!['main']!.options['token'] = '${MEM_TOKEN}'
    await applyImport(i.deps, admin, withVar, ['tracker@main'], {})
    expect((await trackerOf(i)).options['token']).toBe('t-env')
    delete process.env['MEM_TOKEN']
    await expect(applyImport(i.deps, admin, withVar, ['tracker@main'], {})).rejects.toThrow(
      'MEM_TOKEN is not set',
    )
  })

  it('takes no secret written out in a file that came through a conversation (D213)', async () => {
    const i = instance()
    await setUp(i)
    const file = await exported(i)
    const literal = structuredClone(file)
    literal.trackers!['main']!.options['token'] = 't-typed'
    await expect(
      applyImport(i.deps, admin, literal, ['tracker@main'], {}, {}, false),
    ).rejects.toThrow('Main tracker token: a secret never goes through a conversation')
    const key = structuredClone(file)
    key.repos!.keys['deploy'] = PEM
    await expect(applyImport(i.deps, admin, key, ['repos'], {}, {}, false)).rejects.toThrow(
      'SSH key deploy: a secret never goes through a conversation',
    )
    expect((await trackerOf(i)).options['token']).toBe('t-1')
    // Blank keeps this instance's, and ${VAR} is read here, never sent.
    process.env['MEM_TOKEN'] = 't-env'
    const withVar = structuredClone(file)
    withVar.trackers!['main']!.options['token'] = '${MEM_TOKEN}'
    await applyImport(i.deps, admin, withVar, ['tracker@main'], {}, {}, false)
    expect((await trackerOf(i)).options['token']).toBe('t-env')
    delete process.env['MEM_TOKEN']
  })

  it('refuses an agent its runner turns down, in its own words, and writes nothing', async () => {
    const from = instance()
    await setUp(from)
    const file = await exported(from)
    const to = instance()
    const picks = ['instance', 'agents']
    await expect(applyImport(to.deps, admin, file, picks, {})).rejects.toThrow(
      'agent claude: options.auth api-key needs options.env.ANTHROPIC_API_KEY',
    )
    expect(await isFresh(to.store)).toBe(true)

    // A plugin folder of the machine it was exported on.
    const key = { 'agents:claude:env.ANTHROPIC_API_KEY': 'sk-2' }
    const local = structuredClone(file)
    local.agents!['claude']!.options['plugins'] = ['/nowhere/sdd']
    await expect(applyImport(to.deps, admin, local, picks, key)).rejects.toThrow(
      'agent claude: options.plugins: /nowhere/sdd does not exist',
    )
    expect(await isFresh(to.store)).toBe(true)

    await applyImport(to.deps, admin, file, picks, key)
    expect((await to.store.latestSettings('agents'))?.version).toBe(1)
  })

  it('checks an agent with the SSH keys the same file brings, and leaves no copy of them', async () => {
    const to = instance()
    const { configDir } = to.deps
    // Says which key a private repository would be fetched with, and whether it is there.
    writeFileSync(
      join(configDir, 'keyed.mjs'),
      `import { readFileSync } from 'node:fs'
      export default { name: 'keyed', apiVersion: 1, runner: (ctx) => {
        const command = ctx.gitAccess('git@github.com:acme/skills.git')?.sshCommand ?? ''
        const key = readFileSync(/-i '([^']+)'/.exec(command)[1], 'utf8')
        if (!key.includes('PRIVATE KEY')) throw new Error('no key')
        return { start() {} }
      } }`,
    )
    const file = {
      souzu: 'settings',
      version: 1,
      plugins: ['./keyed.mjs'],
      agents: { keyed: { plugin: './keyed.mjs', options: {} } },
      repos: {
        keys: { deploy: '' },
        repos: { acme: { url: 'git@github.com:acme/*', key: 'deploy' } },
      },
    }
    await applyImport(to.deps, admin, file, ['agents', 'repos'], { 'repos:deploy': PEM })
    const left = readdirSync(configDir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => readFileSync(join(f.parentPath, f.name), 'utf8'))
    expect(left.filter((text) => text.includes('BEGIN OPENSSH'))).toEqual([])
  })

  it('refuses an assistant on an agent the instance will not have, and writes nothing', async () => {
    const from = instance()
    await setUp(from)
    const file = { ...(await exported(from)), assistant: { agent: 'gone' } }
    const to = instance()
    await expect(applyImport(to.deps, admin, file, everything(file), {})).rejects.toThrow(
      /assistant: agent: "gone"/,
    )
    expect(await isFresh(to.store)).toBe(true)
  })

  it('refuses agents that leave a rule without its agent, and writes none of them', async () => {
    const i = instance()
    await setUp(i)
    const file = await exported(i)
    delete file.agents!['fake']
    await expect(applyImport(i.deps, admin, file, ['agents'], {})).rejects.toThrow('Main workflow')
    expect((await i.store.latestSettings('agents'))?.version).toBe(1)
  })

  it('refuses while agents run, a plugin missing here, or a tracker that does not open', async () => {
    const from = instance()
    await setUp(from)
    const file = await exported(from)
    const running = instance({ running: true })
    await expect(applyImport(running.deps, admin, file, ['instance'], {})).rejects.toThrow(
      'agents are running',
    )

    const elsewhere = structuredClone(file)
    elsewhere.trackers!['main']!.plugin = '@souzu/not-there'
    elsewhere.plugins.push('@souzu/not-there')
    const to = instance()
    const preview = await previewImport(to.deps, elsewhere)
    expect(preview.missing).toEqual([
      {
        plugin: '@souzu/not-there',
        install: `souzu plugin add @souzu/not-there --config ${configFileIn(to.deps.configDir)}`,
      },
    ])
    await expect(applyImport(to.deps, admin, elsewhere, ['tracker@main'], {})).rejects.toThrow(
      'install these plugins first: @souzu/not-there',
    )

    const unreachable = instance({ probe: '401 from acme' })
    await expect(
      applyImport(unreachable.deps, admin, file, everything(file), {
        'repos:deploy': PEM,
        'tracker@main:token': 't-2',
      }),
    ).rejects.toThrow('Main tracker: 401 from acme')
    expect(await isFresh(unreachable.store)).toBe(true)
  })

  it('counts an instance as fresh until a person saves something beyond the default flow', async () => {
    const i = instance()
    expect(await isFresh(i.store)).toBe(true)
    const main = scopedStore(i.store, 'main')
    await main.saveSettings('flow', undefined, defaultFlow('claude'), 'souzu init')
    expect(await isFresh(i.store)).toBe(true)
    await main.saveSettings('flow', 1, defaultFlow('codex'), 'Eli')
    expect(await isFresh(i.store)).toBe(false)
    const other = instance()
    await other.store.saveSettings('instance', undefined, {}, 'Eli')
    expect(await isFresh(other.store)).toBe(false)
  })

  it('takes a board the file adds only when Boards is picked', async () => {
    const from = instance()
    await setUp(from)
    const file = await exported(from)
    file.boards!.push({ id: 'ops', name: 'Ops' })
    file.flows!['ops'] = { name: 'Ops', flow: structuredClone(file.flows!['main']!.flow) }
    file.trackers!['ops'] = { ...structuredClone(file.trackers!['main']!), name: 'Ops' }
    const i = instance()
    await expect(applyImport(i.deps, admin, file, ['flow@ops'], {})).rejects.toThrow(
      'there is no board Ops here: pick Boards too',
    )
    await applyImport(i.deps, admin, file, ['agents', 'boards', 'flow@ops'], {
      'agents:claude:env.ANTHROPIC_API_KEY': 'sk-2',
    })
    expect((await i.store.latestSettings('boards'))?.value).toEqual([
      { id: 'main', name: 'Main' },
      { id: 'ops', name: 'Ops' },
    ])
    expect((await scopedStore(i.store, 'ops').latestSettings('flow'))?.value).toEqual(
      defaultFlow('fake'),
    )
  })

  it('exports only the parts picked, and an import offers only those', async () => {
    const from = instance()
    await setUp(from)
    expect((await exportParts(exportDeps(from))).map((p) => p.pick)).toEqual([
      'instance',
      'agents',
      'assistant',
      'repos',
      'boards',
      'flow@main',
      'tracker@main',
    ])
    const file = await exported(from, ['flow@main', 'tracker@main'])
    expect(Object.keys(file)).toEqual(['souzu', 'version', 'plugins', 'flows', 'trackers'])
    expect(file.plugins).toEqual([TRACKER])
    await expect(exported(from, [])).rejects.toThrow('pick at least one part to export')
    await expect(exported(from, ['flow@ops'])).rejects.toThrow('flow@ops is not a part')

    // One board's parts without the list: this instance keeps its boards.
    const to = instance()
    await to.store.saveSettings(
      'boards',
      undefined,
      [
        { id: 'main', name: 'Main' },
        { id: 'ops', name: 'Ops' },
      ],
      'Eli',
    )
    await to.store.saveSettings(
      'agents',
      undefined,
      { fake: { plugin: '@souzu/fake-runner', options: { seconds: 0 } } },
      'Eli',
    )
    const preview = await previewImport(to.deps, file)
    expect(preview.parts.map((p) => p.pick)).toEqual(['flow@main', 'tracker@main'])
    expect(preview.secrets.map((s) => s.id)).toEqual(['tracker@main:token'])
    await expect(applyImport(to.deps, admin, file, ['agents'], {})).rejects.toThrow(
      'agents is not in this file',
    )
    const { written } = await applyImport(to.deps, admin, file, ['flow@main', 'tracker@main'], {
      'tracker@main:token': 't-2',
    })
    expect(written).toEqual(['tracker@main', 'flow@main'])
    expect((await to.store.latestSettings('boards'))?.value).toHaveLength(2)
    expect(await trackerOf(to)).toEqual({
      plugin: TRACKER,
      options: { site: 'acme', token: 't-2' },
    })
  })

  it("carries a board's saved roadmap, and keeps the phase types the board's phases are (D209)", async () => {
    const from = instance()
    await setUp(from)
    const roadmap = {
      ...DEFAULT_ROADMAP,
      tags: ['MVP', 'MLP'],
      holidays: [{ name: 'New Year', start: '2026-12-31', end: '2027-01-02' }],
    }
    await scopedStore(from.store, 'main').saveSettings('roadmap', undefined, roadmap, 'Eli')
    expect((await exportParts(exportDeps(from))).map((p) => p.pick)).toContain('roadmap@main')
    const file = await exported(from, ['roadmap@main'])
    expect(file.roadmaps).toEqual({ main: { name: 'Main', roadmap } })

    const to = instance()
    const { written } = await applyImport(to.deps, admin, file, ['roadmap@main'], {})
    expect(written).toEqual(['roadmap@main'])
    expect((await scopedStore(to.store, 'main').latestSettings('roadmap'))?.value).toEqual(roadmap)

    // A phase here is Research, which a file without it would orphan.
    await scopedStore(to.store, 'main').savePhase({
      id: 'p1',
      epic: 'EPIC-1',
      type: 'research',
      start: '2026-12-21',
      end: '2026-12-25',
    })
    const dropping = {
      ...file,
      roadmaps: {
        main: {
          name: 'Main',
          roadmap: {
            ...roadmap,
            phaseTypes: roadmap.phaseTypes.filter((t) => t.id !== 'research'),
          },
        },
      },
    }
    await expect(applyImport(to.deps, admin, dropping, ['roadmap@main'], {})).rejects.toThrow(
      'Main roadmap: 1 of its phases are of a type the file drops',
    )
    const broken = { ...file, roadmaps: { main: { name: 'Main', roadmap: { tags: 'x' } } } }
    await expect(applyImport(to.deps, admin, broken, ['roadmap@main'], {})).rejects.toThrow(
      'Main roadmap:',
    )
  })

  it("puts a board's parts into another board when asked, one source to a board", async () => {
    const from = instance()
    await setUp(from)
    const file = await exported(from, ['flow@main', 'tracker@main'])
    const i = instance()
    await setUp(i)
    await i.store.saveSettings(
      'boards',
      undefined,
      [
        { id: 'main', name: 'Main' },
        { id: 'ops', name: 'Ops' },
      ],
      'Eli',
    )
    const preview = await previewImport(i.deps, file)
    expect(preview.targets).toEqual({
      here: [
        { id: 'main', name: 'Main' },
        { id: 'ops', name: 'Ops' },
      ],
    })
    expect(preview.parts.map((p) => p.board)).toEqual([
      { id: 'main', name: 'Main' },
      { id: 'main', name: 'Main' },
    ])
    expect(preview.secrets.find((s) => s.id === 'tracker@main:token')?.keptOn).toEqual(['main'])

    const ops = scopedStore(i.store, 'ops')
    expect((await ops.latestSettings('flow'))?.value).toBeUndefined()
    const { written } = await applyImport(i.deps, admin, file, ['flow@main'], {}, { main: 'ops' })
    expect(written).toEqual(['flow@ops'])
    expect((await ops.latestSettings('flow'))?.value).toEqual(defaultFlow('fake'))
    expect((await scopedStore(i.store, 'main').latestSettings('flow'))?.version).toBe(1)

    await expect(
      applyImport(i.deps, admin, file, ['flow@main'], {}, { main: 'qa' }),
    ).rejects.toThrow('there is no board qa here to take Main')
    await expect(
      applyImport(i.deps, admin, file, ['flow@main'], {}, { elsewhere: 'ops' }),
    ).rejects.toThrow('elsewhere is not a board in this file')
    const two = structuredClone(file)
    two.flows!['ops'] = { name: 'Ops', flow: defaultFlow('fake') }
    await expect(
      applyImport(i.deps, admin, two, ['flow@main', 'flow@ops'], {}, { main: 'ops' }),
    ).rejects.toThrow('Main and Ops both put their flow into Ops')
  })
})
