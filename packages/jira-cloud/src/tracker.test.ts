import {
  createStatusMap,
  EditConflict,
  InvalidInput,
  NotFound,
  type TrackerPort,
} from '@souzu/core'
import { describeTrackerContract } from '@souzu/testkit'
import { existsSync } from 'node:fs'
import { describe, expect, it, vi } from 'vite-plus/test'
import {
  createClient,
  createFetch,
  JiraHttpError,
  type JiraFetch,
  type JiraRequest,
} from './client'
import { JIRA_FORM } from './form'
import { parseOptions } from './options'
import { allowsMove, createJiraTracker } from './tracker'

// A tracker of project S over a fake Jira.
const trackerOn = (jira: JiraRequest) => ({
  tracker: createJiraTracker(
    {
      clock: { now: () => new Date(0) },
      configDir: '',
      dataDir: '',
      statuses: createStatusMap({ item: { todo: '1', done: '3' }, task: { 'to-do': '1' } }),
    },
    parseOptions({
      baseUrl: 'https://x.atlassian.net',
      email: 'e',
      apiToken: 't',
      project: 'S',
      issueTypes: { items: ['10'], task: '11' },
      dependencyLinkType: '1',
    }),
    jira,
    (() => Promise.reject(new Error('not used'))) as JiraFetch,
  ),
})

describe('jira-cloud options', () => {
  it('takes what a person typed as the lookup does: trimmed, the project key in upper case', () => {
    expect(
      parseOptions({
        baseUrl: ' https://x.atlassian.net/ ',
        email: ' e ',
        apiToken: ' t ',
        project: ' kan ',
        issueTypes: { items: ['10'], task: '11' },
        dependencyLinkType: '1',
      }),
    ).toMatchObject({
      baseUrl: 'https://x.atlassian.net',
      email: 'e',
      apiToken: 't',
      project: 'KAN',
    })
  })
})

describe('jira-cloud allowsMove', () => {
  const workflow = {
    name: 'w',
    statuses: [],
    transitions: [
      { type: 'INITIAL' as const, toStatusReference: '1' },
      { type: 'GLOBAL' as const, toStatusReference: '2' },
      { type: 'DIRECTED' as const, toStatusReference: '3', links: [{ fromStatusReference: '2' }] },
    ],
  }

  it('a global transition is open from anywhere, a directed one from its links only', () => {
    expect(allowsMove(workflow, '3', '2')).toBe(true)
    expect(allowsMove(workflow, '2', '3')).toBe(true)
    expect(allowsMove(workflow, '1', '3')).toBe(false)
    expect(allowsMove(workflow, '2', '1')).toBe(false)
  })
})

describe('jira-cloud reads on the way to a start', () => {
  // A start lists each kind's statuses and runs doctor back to back, and each of those reads
  // the project's statuses and its boards. Read once and shared, or every start waits on the
  // same Jira round trips three times over.
  const fake = () => {
    const asked: string[] = []
    let clock = 0
    const jira = (async (method: string, path: string) => {
      asked.push(`${method} ${path}`)
      if (path === '/project/S') return { id: '100' }
      if (path.startsWith('/mypermissions'))
        return { permissions: { MANAGE_SPRINTS_PERMISSION: { havePermission: true } } }
      if (path === '/project/S/statuses')
        return [
          { id: '10', statuses: [{ id: '1', name: 'To Do' }] },
          { id: '11', statuses: [{ id: '2', name: 'To Do' }] },
        ]
      if (path.startsWith('/rest/agile/1.0/board?'))
        return {
          values: [
            { id: 7, name: 'S board' },
            { id: 8, name: 'Other' },
          ],
        }
      // Board 7 runs no sprints and keeps no backlog.
      if (path.startsWith('/rest/agile/1.0/board/7/sprint')) throw new JiraHttpError('no', 400)
      if (path === '/rest/agile/1.0/board/7/features') return { features: [] }
      if (path.startsWith('/rest/agile/1.0/board/'))
        return { columnConfig: { columns: [{ name: 'To Do', statuses: [{ id: '1' }] }] } }
      if (path === '/workflows')
        return {
          workflows: [
            {
              name: 'w',
              statuses: [{ statusReference: '1' }, { statusReference: '2' }],
              transitions: [],
            },
          ],
        }
      throw new Error(`unexpected ${method} ${path}`)
    }) as JiraRequest
    const tracker = createJiraTracker(
      {
        clock: { now: () => new Date(clock) },
        configDir: '',
        dataDir: '',
        statuses: createStatusMap({ item: { todo: '1' }, task: { 'to-do': '2' } }),
      },
      parseOptions({
        baseUrl: 'https://x.atlassian.net',
        email: 'e',
        apiToken: 't',
        project: 'S',
        issueTypes: { items: ['10'], task: '11' },
        dependencyLinkType: '1',
      }),
      jira,
      (() => Promise.reject(new Error('not used'))) as JiraFetch,
    )
    return { tracker, asked, later: (ms: number) => (clock += ms) }
  }
  // The first round's look at the sprints comes right after: the boards are read once for both.
  const start = async (tracker: TrackerPort) => {
    await tracker.listStatuses?.('item')
    await tracker.listStatuses?.('task')
    const findings = await tracker.doctor?.([{ kind: 'task', from: 'to-do', to: 'to-do' }])
    await tracker.sprints?.()
    return findings
  }

  it('asks Jira for each thing once, and finds the same', async () => {
    const { tracker, asked } = fake()
    const findings = await start(tracker)
    expect(asked.filter((a, i) => asked.indexOf(a) !== i)).toEqual([])
    expect(findings).toEqual([
      {
        level: 'error',
        message:
          'Jira does not let a task go from to-do to to-do, which a rule does: the agent\'s work would end with the card stuck. Add a transition from status 2 to 2 in the workflow "w"',
      },
      {
        level: 'warning',
        message:
          'cards in task status to-do do not show on the Jira board "S board", though agents still work on them: no column there holds status 2. Add it to a column if people follow that board',
      },
      {
        level: 'warning',
        message:
          'cards in task status to-do do not show on the Jira board "Other", though agents still work on them: no column there holds status 2. Add it to a column if people follow that board',
      },
    ])
  })

  it('reads them again a little later, so a column moved in Jira shows on the next look', async () => {
    const { tracker, asked, later } = fake()
    await start(tracker)
    const first = asked.length
    later(10_000)
    await tracker.listStatuses?.('item')
    expect(asked.slice(first)).toContain('GET /project/S/statuses')
  })
})

describe('jira-cloud doctor on the board order (D159)', () => {
  const doctorWith = (columns: { name: string; statuses: { id: string }[] }[]) => {
    const jira = (async (method: string, path: string) => {
      if (path === '/project/S') return { id: '100' }
      if (path === '/project/S/statuses')
        return [{ id: '10', statuses: ['1', '2', '3'].map((id) => ({ id, name: id })) }]
      if (path.startsWith('/mypermissions'))
        return { permissions: { MANAGE_SPRINTS_PERMISSION: { havePermission: true } } }
      if (path.startsWith('/rest/agile/1.0/board?'))
        return {
          values: [
            { id: 7, name: 'S board' },
            { id: 8, name: 'Other' },
          ],
        }
      if (path === '/rest/agile/1.0/board/7/configuration') return { columnConfig: { columns } }
      if (path === '/rest/agile/1.0/board/8/configuration')
        return { columnConfig: { columns: [...columns].reverse() } }
      throw new Error(`unexpected ${method} ${path}`)
    }) as JiraRequest
    const tracker = createJiraTracker(
      {
        clock: { now: () => new Date(0) },
        configDir: '',
        dataDir: '',
        // "gone" is keyed to a status the project lacks: listStatuses reports it, not the order.
        statuses: createStatusMap({ item: { todo: '1', gone: '9', doing: '2', done: '3' } }),
      },
      parseOptions({
        baseUrl: 'https://x.atlassian.net',
        email: 'e',
        apiToken: 't',
        project: 'S',
        issueTypes: { items: ['10'], task: '10' },
        dependencyLinkType: '1',
      }),
      jira,
      (() => Promise.reject(new Error('not used'))) as JiraFetch,
    )
    return tracker.doctor?.([])
  }

  it('warns when the first board shows the statuses out of their order, and a push fixes it', async () => {
    expect(
      await doctorWith([
        { name: 'To Do', statuses: [{ id: '1' }] },
        { name: 'Done', statuses: [{ id: '3' }] },
        { name: 'Doing', statuses: [{ id: '2' }] },
      ]),
    ).toEqual([
      {
        level: 'warning',
        message:
          'the Jira board "S board" has its columns in another order than here (todo › doing › done): there they are To Do › Done › Doing. Nothing stops working',
        pushFixes: true,
      },
    ])
  })

  it('says nothing when it does; the other boards are not the one souzu reads', async () => {
    expect(
      await doctorWith([
        { name: 'To Do', statuses: [{ id: '1' }] },
        { name: 'Doing', statuses: [{ id: '2' }, { id: '3' }] },
      ]),
    ).toEqual([])
  })
})

describe('jira-cloud people', () => {
  it('lists the people with their avatar, leaving apps out', async () => {
    const jira = (async (_method: string, path: string) => {
      if (!path.startsWith('/user/assignable/search?project=S'))
        throw new Error(`unexpected ${path}`)
      return [
        {
          accountId: 'a1',
          displayName: 'Eli',
          accountType: 'atlassian',
          avatarUrls: { '24x24': 'https://cdn/eli-24.png', '48x48': 'https://cdn/eli-48.png' },
        },
        { accountId: 'a2', displayName: 'No Face', accountType: 'atlassian' },
        { accountId: 'bot', displayName: 'Automation', accountType: 'app' },
      ]
    }) as JiraRequest
    const tracker = createJiraTracker(
      {
        clock: { now: () => new Date(0) },
        configDir: '',
        dataDir: '',
        statuses: createStatusMap({ item: { todo: '1' } }),
      },
      parseOptions({
        baseUrl: 'https://x.atlassian.net',
        email: 'e',
        apiToken: 't',
        project: 'S',
        issueTypes: { items: ['10'], task: '11' },
        dependencyLinkType: '1',
      }),
      jira,
      (() => Promise.reject(new Error('not used'))) as JiraFetch,
    )
    expect(await tracker.people?.()).toEqual([
      { id: 'a1', name: 'Eli', avatar: 'https://cdn/eli-48.png' },
      { id: 'a2', name: 'No Face' },
    ])
  })
})

describe('jira-cloud on a board with sprints (D140)', () => {
  // A fake Jira: one board, its sprints as given; records the JQL searched and what was moved.
  const fake = (active: number[] | 'none') => {
    const searched: string[] = []
    const posted: { path: string; body: unknown }[] = []
    let clock = 0
    const issue = {
      key: 'S-1',
      fields: {
        summary: 's',
        description: null,
        status: { id: '1' },
        labels: [],
        issuetype: { id: '10' },
        project: { key: 'S' },
        updated: '2026-12-04T07:00:00.000+0000',
      },
    }
    const jira = (async (method: string, path: string, body?: unknown) => {
      if (path.startsWith('/rest/agile/1.0/board?')) return { values: [{ id: 7 }] }
      if (path.startsWith('/rest/agile/1.0/board/7/sprint')) {
        if (active === 'none') throw new JiraHttpError('此看板不支援衝刺', 400)
        return { values: active.map((id) => ({ id, name: `S${id}`, state: 'active' })) }
      }
      if (path === '/rest/agile/1.0/board/7/configuration') return { columnConfig: { columns: [] } }
      if (path === '/rest/agile/1.0/board/7/features')
        return { features: [{ feature: 'jsw.agility.backlog', state: 'DISABLED' }] }
      if (path === '/search/jql') {
        searched.push((body as { jql: string }).jql)
        return { issues: [issue] }
      }
      if (method === 'POST' && path === '/issue') return { key: 'S-1' }
      if (method === 'GET' && path.startsWith('/issue/S-1')) return issue
      posted.push({ path, body })
      return {}
    }) as JiraRequest
    const tracker = createJiraTracker(
      {
        clock: { now: () => new Date(clock) },
        configDir: '',
        dataDir: '',
        statuses: createStatusMap({ item: { todo: '1' }, task: { 'to-do': '1' } }),
      },
      parseOptions({
        baseUrl: 'https://x.atlassian.net',
        email: 'e',
        apiToken: 't',
        project: 'S',
        issueTypes: { items: ['10'], task: '11' },
        dependencyLinkType: '1',
      }),
      jira,
      (() => Promise.reject(new Error('not used'))) as JiraFetch,
    )
    const later = (ms: number) => {
      clock += ms
    }
    return { tracker, searched, posted, later }
  }

  it('lists only the items of the sprints under way, and puts a new item in one', async () => {
    const { tracker, searched, posted } = fake([41, 42])
    await tracker.list('item', ['todo'])
    await tracker.list('task', ['to-do'])
    expect(searched[0]).toContain('AND sprint in (41, 42)')
    // Tasks follow their item.
    expect(searched[1]).not.toContain('sprint')
    await tracker.createItem({ title: 's', body: '', status: 'todo' })
    expect(posted).toContainEqual({
      path: '/rest/agile/1.0/sprint/41/issue',
      body: { issues: ['S-1'] },
    })
  })

  it('never puts an item made for the backlog in the sprint, where an agent could take it', async () => {
    const { tracker, posted } = fake([41])
    await tracker.createItem({ title: 's', body: '', status: 'todo', backlog: true })
    expect(posted).toEqual([])
  })

  it('shows no items while no sprint is under way, and every item on a board without sprints', async () => {
    const between = fake([])
    expect(await between.tracker.list('item', ['todo'])).toEqual([])
    expect(between.searched).toEqual([])
    const kanban = fake('none')
    expect(await kanban.tracker.list('item', ['todo'])).toHaveLength(1)
    expect(kanban.searched[0]).not.toContain('sprint')
    await kanban.tracker.createItem({ title: 's', body: '', status: 'todo' })
    expect(kanban.posted).toEqual([])
  })

  it('asks for the sprints again only after a minute', async () => {
    const { tracker, searched, later } = fake([41])
    await tracker.list('item', ['todo'])
    later(59_000)
    await tracker.list('item', ['todo'])
    expect(searched).toHaveLength(2)
    later(2_000)
    await tracker.list('item', ['todo'])
    expect(searched).toHaveLength(3)
  })
})

describe('jira-cloud sprints from souzu (D201)', () => {
  // A fake Jira: board 7 with the sprints given, keeping every write; S-1 is any search's hit.
  const fake = (open: Record<string, unknown>[] | 'none', rights = true) => {
    const calls: { method: string; path: string; body?: unknown }[] = []
    const sprints = open === 'none' ? [] : open.map((s) => ({ ...s }))
    const jira = (async (method: string, path: string, body?: unknown) => {
      calls.push({ method, path, body })
      if (path.startsWith('/rest/agile/1.0/board?')) return { values: [{ id: 7, name: 'S board' }] }
      if (path.startsWith('/rest/agile/1.0/board/7/sprint')) {
        if (open === 'none') throw new JiraHttpError('此看板不支援衝刺', 400)
        return { values: sprints, total: 3, isLast: true }
      }
      const one = /^\/rest\/agile\/1\.0\/sprint\/(\d+)$/.exec(path)
      if (one !== null) {
        const sprint = sprints.find((x) => x['id'] === Number(one[1]))
        if (sprint === undefined) throw new JiraHttpError('nope', 404)
        if (method === 'POST') Object.assign(sprint, body)
        return sprint
      }
      if (method === 'POST' && path === '/rest/agile/1.0/sprint')
        return { id: 50, state: 'future', ...(body as object) }
      if (path === '/search/jql')
        return {
          issues: [
            {
              key: 'S-1',
              fields: {
                summary: 's',
                description: null,
                status: { id: '1' },
                labels: [],
                issuetype: { id: '10' },
                project: { key: 'S' },
              },
            },
          ],
        }
      if (path === '/project/S') return { id: '100' }
      if (path === '/project/S/statuses') return []
      if (path === '/rest/agile/1.0/board/7/configuration') return { columnConfig: { columns: [] } }
      if (path.startsWith('/mypermissions'))
        return { permissions: { MANAGE_SPRINTS_PERMISSION: { havePermission: rights } } }
      return {}
    }) as JiraRequest
    const tracker = createJiraTracker(
      {
        clock: { now: () => new Date(0) },
        configDir: '',
        dataDir: '',
        statuses: createStatusMap({ item: { todo: '1', done: '3' }, task: { 'to-do': '1' } }),
      },
      parseOptions({
        baseUrl: 'https://x.atlassian.net',
        email: 'e',
        apiToken: 't',
        project: 'S',
        issueTypes: { items: ['10'], task: '11' },
        dependencyLinkType: '1',
      }),
      jira,
      (() => Promise.reject(new Error('not used'))) as JiraFetch,
    )
    const writes = () => calls.filter((c) => c.method !== 'GET' && c.path !== '/search/jql')
    const searched = () =>
      calls.filter((c) => c.path === '/search/jql').map((c) => (c.body as { jql: string }).jql)
    return { tracker, calls, writes, searched }
  }
  const S41 = { id: 41, name: 'S Sprint 1', state: 'active', startDate: 'a', endDate: 'b' }
  const S42 = { id: 42, name: 'S Sprint 2', state: 'future', goal: 'g' }

  it('lists the sprints not closed, and none on a board without them', async () => {
    expect(await fake([S41, S42]).tracker.sprints?.()).toEqual([
      { id: '41', name: 'S Sprint 1', goal: '', state: 'active', startDate: 'a', endDate: 'b' },
      { id: '42', name: 'S Sprint 2', goal: 'g', state: 'future' },
    ])
    expect(await fake('none').tracker.sprints?.()).toBeUndefined()
  })

  it('plans with a search per sprint and one for the backlog that leaves out done', async () => {
    const { tracker, searched } = fake([S41, S42])
    const groups = await tracker.plan?.('done')
    // S-1 is every search's hit, as an issue carried over from a closed sprint is the backlog
    // search's: in a sprint, it is not in the backlog.
    expect(groups?.map((g) => [g.sprint, g.items.map((i) => i.ref)])).toEqual([
      ['41', ['S-1']],
      ['42', ['S-1']],
      [undefined, []],
    ])
    expect(searched()).toEqual([
      'project = "S" AND issuetype in (10) AND sprint = 41 ORDER BY Rank ASC',
      'project = "S" AND issuetype in (10) AND sprint = 42 ORDER BY Rank ASC',
      'project = "S" AND issuetype in (10) AND (sprint is EMPTY OR sprint not in openSprints()) AND status != 3 ORDER BY Rank ASC',
    ])
  })

  it('names a new sprint after the board count, and asks for the sprints again after', async () => {
    const { tracker, writes, calls } = fake([S41])
    await tracker.sprints?.()
    const made = await tracker.createSprint?.({ goal: 'go', startDate: '2026-12-24T08:00:00Z' })
    expect(made).toMatchObject({ id: '50', name: 'S Sprint 4', state: 'future' })
    expect(writes()).toEqual([
      {
        method: 'POST',
        path: '/rest/agile/1.0/sprint',
        body: {
          name: 'S Sprint 4',
          originBoardId: 7,
          goal: 'go',
          startDate: '2026-12-24T08:00:00.000Z',
        },
      },
    ])
    const asked = calls.length
    await tracker.sprints?.()
    expect(calls.slice(asked).map((c) => c.path)).toContain(
      '/rest/agile/1.0/board/7/sprint?state=active,future&startAt=0',
    )
  })

  it('changes only the fields given, with a POST: a PUT would clear the rest', async () => {
    const { tracker, writes } = fake([S41, S42])
    await tracker.updateSprint?.('42', { name: ' Launch ' })
    expect(writes()).toEqual([
      { method: 'POST', path: '/rest/agile/1.0/sprint/42', body: { name: 'Launch' } },
    ])
  })

  it('starts a sprint with both dates, and refuses one without them', async () => {
    const { tracker, writes } = fake([
      { id: 42, name: 'S Sprint 2', state: 'future', startDate: 'a', endDate: 'b' },
      { id: 43, name: 'S Sprint 3', state: 'future' },
    ])
    await tracker.startSprint?.('42')
    expect(writes()).toEqual([
      {
        method: 'POST',
        path: '/rest/agile/1.0/sprint/42',
        body: { state: 'active', startDate: 'a', endDate: 'b' },
      },
    ])
    await expect(tracker.startSprint?.('43')).rejects.toThrow('needs a start and an end')
  })

  it('completes an active sprint only, and moves issues 50 a call', async () => {
    const { tracker, writes } = fake([S41, S42])
    await expect(tracker.completeSprint?.('42')).rejects.toBeInstanceOf(InvalidInput)
    await tracker.completeSprint?.('41')
    const refs = Array.from({ length: 51 }, (_, i) => `S-${i + 1}`)
    await tracker.moveToSprint?.(refs, '42')
    await tracker.moveToSprint?.(['S-1'], undefined)
    expect(writes().map((w) => [w.path, (w.body as { issues?: string[] }).issues?.length])).toEqual(
      [
        ['/rest/agile/1.0/sprint/41', undefined],
        ['/rest/agile/1.0/sprint/42/issue', 50],
        ['/rest/agile/1.0/sprint/42/issue', 1],
        ['/rest/agile/1.0/backlog/issue', 1],
      ],
    )
    await expect(tracker.moveToSprint?.(['S-1'], '99')).rejects.toBeInstanceOf(NotFound)
  })

  it('looks back at the closed sprints, the last completed first, and searches one for its items (D203)', async () => {
    const { tracker, searched } = fake([S41])
    const closed = [
      { id: 30, name: 'S Sprint 1', state: 'closed', completeDate: '2026-12-01T00:00:00Z' },
      { id: 31, name: 'S Sprint 2', state: 'closed', completeDate: '2026-12-15T00:00:00Z' },
    ]
    const closedFake = fake(closed)
    expect((await closedFake.tracker.closedSprints?.())?.map((s) => s.name)).toEqual([
      'S Sprint 2',
      'S Sprint 1',
    ])
    expect(
      closedFake.calls.some((c) =>
        c.path.startsWith('/rest/agile/1.0/board/7/sprint?state=closed'),
      ),
    ).toBe(true)
    expect((await tracker.sprintItems?.('41'))?.map((i) => i.ref)).toEqual(['S-1'])
    expect(searched()).toEqual([
      'project = "S" AND issuetype in (10) AND sprint = 41 ORDER BY Rank ASC',
    ])
    await expect(tracker.sprintItems?.('nope')).rejects.toBeInstanceOf(NotFound)
  })

  // The answers seen on a real board: one planned then carried over, and one made in the sprint,
  // which Jira keeps no entry of.
  it('reads when items went in and out of sprints from their history (D235)', async () => {
    const asked: { path: string; body?: unknown }[] = []
    const jira = (async (_: string, path: string, body?: unknown) => {
      asked.push({ path, body })
      if (path === '/field')
        return [
          {
            id: 'customfield_1',
            name: '衝刺',
            schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' },
          },
        ]
      if (path === '/search/jql')
        return {
          issues: [
            {
              id: '1',
              key: 'S-1',
              fields: { created: '2026-12-20T08:00:00.000+0800', customfield_1: [] },
            },
            {
              id: '2',
              key: 'S-2',
              fields: { created: '2026-12-23T08:00:00.000+0800', customfield_1: [{ id: 35 }] },
            },
            // Changed meanwhile, but never in the sprint.
            {
              id: '3',
              key: 'S-3',
              fields: { created: '2026-12-22T08:00:00.000+0800', customfield_1: null },
            },
          ],
        }
      if (path === '/changelog/bulkfetch')
        return {
          issueChangeLogs: [
            {
              issueId: '1',
              changeHistories: [
                {
                  created: Date.parse('2026-12-25T00:00:00Z'),
                  items: [{ from: '35', to: '35, 36' }],
                },
                { created: Date.parse('2026-12-21T00:00:00Z'), items: [{ from: '', to: '35' }] },
              ],
            },
          ],
        }
      throw new Error(`unexpected ${path}`)
    }) as JiraRequest
    const { tracker } = trackerOn(jira)
    expect(await tracker.sprintMoves?.(['35', 'nope'], '2026-12-21T00:00:00Z')).toEqual({
      'S-1': [
        { at: '2026-12-21T00:00:00.000Z', sprints: ['35'] },
        { at: '2026-12-25T00:00:00.000Z', sprints: ['35', '36'] },
      ],
      'S-2': [{ at: '2026-12-23T00:00:00.000Z', sprints: ['35'] }],
    })
    expect(asked[1]?.body).toMatchObject({
      jql: 'project = "S" AND issuetype in (10) AND (sprint in (35) OR updated >= "2026-12-20")',
    })
    expect(await tracker.sprintMoves?.([], '2026-12-21T00:00:00Z')).toEqual({})
  })

  describe('estimates (D236)', () => {
    const board = (estimation: unknown) => {
      let points: number | null = 3
      const calls: { method: string; path: string; body?: unknown }[] = []
      const jira = (async (method: string, path: string, body?: unknown) => {
        calls.push({ method, path, body })
        if (path.startsWith('/rest/agile/1.0/board?')) return { values: [{ id: 7, name: 'S' }] }
        if (path === '/rest/agile/1.0/board/7/configuration')
          return { columnConfig: { columns: [] }, estimation }
        if (path === '/rest/agile/1.0/issue/S-1/estimation?boardId=7') {
          const { value } = body as { value: string | null }
          points = value === null ? null : Number(value)
          return {}
        }
        if (path.startsWith('/issue/S-1?'))
          return {
            key: 'S-1',
            fields: {
              summary: 's',
              description: null,
              status: { id: '1' },
              labels: [],
              issuetype: { id: '10' },
              project: { key: 'S' },
              attachment: [],
              customfield_9: points,
            },
          }
        throw new Error(`unexpected ${method} ${path}`)
      }) as JiraRequest
      return { ...trackerOn(jira), calls }
    }

    it('reads and writes the field the board estimates in, asking for the board once', async () => {
      const { tracker, calls } = board({ type: 'field', field: { fieldId: 'customfield_9' } })
      expect(await tracker.estimates?.()).toBe(true)
      expect((await tracker.get('S-1')).estimate).toBe(3)
      expect((await tracker.setEstimate?.('S-1', 0.5))?.estimate).toBe(0.5)
      expect(await tracker.setEstimate?.('S-1', undefined)).not.toHaveProperty('estimate')
      expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([
        { value: '0.5' },
        { value: null },
      ])
      expect(calls.filter((c) => c.path.endsWith('/configuration'))).toHaveLength(1)
    })

    it('has none where the board does not estimate, or does in hours', async () => {
      for (const off of [
        null,
        undefined,
        { type: 'field', field: { fieldId: 'timeoriginalestimate' } },
      ]) {
        const { tracker, calls } = board(off)
        expect(await tracker.estimates?.()).toBe(false)
        expect(await tracker.get('S-1')).not.toHaveProperty('estimate')
        expect(calls.at(-1)?.path).not.toContain('customfield')
      }
    })
  })

  it('archives and restores in Jira, saying what it could not (D203)', async () => {
    const { tracker, writes } = fake([S41])
    await tracker.archive?.(['S-1', 'S-2'])
    await tracker.restore?.(['S-1'])
    expect(writes()).toEqual([
      { method: 'PUT', path: '/issue/archive', body: { issueIdsOrKeys: ['S-1', 'S-2'] } },
      { method: 'PUT', path: '/issue/unarchive', body: { issueIdsOrKeys: ['S-1'] } },
    ])
  })

  it('doctor warns when the account cannot manage the sprints the board has', async () => {
    const warned = async (open: Record<string, unknown>[] | 'none', rights: boolean) =>
      ((await fake(open, rights).tracker.doctor?.([])) ?? []).some((f) =>
        f.message.includes('cannot manage sprints'),
      )
    expect(await warned([S41], false)).toBe(true)
    expect(await warned([S41], true)).toBe(false)
    expect(await warned('none', false)).toBe(false)
  })
})

describe('jira-cloud images in a list', () => {
  type Card = { key: string; media: string[]; files: string[]; text?: string }
  // linked: Jira names the media id in the link around each image, else a plain <img> (D182).
  const fake = (cards: Card[], linked = true) => {
    const rendered: string[] = []
    let failing = false
    // What the description says by the time it is rendered, after the list was read.
    let meanwhile: string | undefined
    const issue = ({ key, media, files, text = 'see' }: Card) => ({
      key,
      fields: {
        summary: key,
        description: {
          type: 'doc',
          version: 1,
          content: [
            { type: 'paragraph', content: [{ type: 'text', text }] },
            ...media.map((id) => ({
              type: 'mediaSingle',
              content: [{ type: 'media', attrs: { type: 'file', id, collection: '' } }],
            })),
          ],
        },
        status: { id: '1' },
        labels: [],
        issuetype: { id: '10' },
        project: { key: 'S' },
        attachment: files.map((id) => ({ id, filename: `${id}.png` })),
      },
    })
    const { tracker } = trackerOn((async (_method: string, path: string) => {
      if (path.startsWith('/rest/agile/1.0/board?')) return { values: [] }
      if (path === '/search/jql') return { issues: cards.map(issue) }
      const card = cards.find((c) => path.startsWith(`/issue/${c.key}?`))
      if (card === undefined || !path.includes('renderedFields'))
        throw new Error(`unexpected ${path}`)
      rendered.push(card.key)
      if (failing) throw new JiraHttpError('busy', 503)
      // Its nth image is of its nth file.
      const description = card.files
        .slice(0, card.media.length)
        .map((id, i) => {
          const at = `/rest/api/3/attachment/content/${id}`
          return linked
            ? `<a href="${at}"><img data-media-services-id="${card.media[i]}"></a>`
            : `<img src="https://x.atlassian.net${at}">`
        })
        .join('')
      return {
        ...issue(meanwhile === undefined ? card : { ...card, text: meanwhile }),
        renderedFields: { description },
      }
    }) as JiraRequest)
    return {
      rendered,
      fail: (on: boolean) => (failing = on),
      editMeanwhile: (text: string | undefined) => (meanwhile = text),
      bodies: async () => (await tracker.list('item', ['todo'])).map((u) => u.body),
    }
  }

  it.each([
    ['the media id is in the link around the image', true],
    ['the images are plain ones, matched by their order (D182)', false],
  ])('renders an issue once, however often it is listed: %s', async (_, linked) => {
    const cards = Array.from({ length: 30 }, (_, i) => ({
      key: `S-${i}`,
      media: [`m${i}`],
      files: [`${i}`],
    }))
    const { bodies, rendered } = fake(cards, linked)
    const first = await bodies()
    expect(first[7]).toBe('see\n\n![7.png](attachment:7)')
    expect(rendered).toHaveLength(30)
    expect(await bodies()).toEqual(first)
    expect(rendered).toHaveLength(30)
  })

  it('renders again once its images or its attachments change', async () => {
    const card = { key: 'S-1', media: ['a'], files: ['1'] }
    const { bodies, rendered } = fake([card])
    await bodies()
    card.files = ['2', '1']
    expect(await bodies()).toEqual(['see\n\n![2.png](attachment:2)'])
    card.media = ['a', 'b']
    expect(await bodies()).toEqual(['see\n\n![2.png](attachment:2)\n\n![1.png](attachment:1)'])
    expect(rendered).toHaveLength(3)
  })

  it('renders again once the text around the images changes, and only then', async () => {
    const card = { key: 'S-1', media: ['a'], files: ['1'], text: 'see' }
    const { bodies, rendered } = fake([card], false)
    await bodies()
    card.text = 'look'
    expect(await bodies()).toEqual(['look\n\n![1.png](attachment:1)'])
    await bodies()
    expect(rendered).toHaveLength(2)
  })

  it('keeps nothing from a failed or partial answer, or one of an issue edited meanwhile', async () => {
    const failed = fake([{ key: 'S-1', media: ['a'], files: ['1'] }])
    failed.fail(true)
    await expect(failed.bodies()).rejects.toThrow('busy')
    failed.fail(false)
    expect(await failed.bodies()).toEqual(['see\n\n![1.png](attachment:1)'])

    const partial = fake([{ key: 'S-1', media: ['a', 'b'], files: ['1'] }])
    await partial.bodies()
    await partial.bodies()
    expect(partial.rendered).toHaveLength(2)

    const edited = fake([{ key: 'S-1', media: ['a'], files: ['1'] }], false)
    edited.editMeanwhile('new')
    await edited.bodies()
    edited.editMeanwhile(undefined)
    await edited.bodies()
    await edited.bodies()
    expect(edited.rendered).toHaveLength(2)
  })

  it('forgets the issue read longest ago past 2000 of them', async () => {
    const cards = Array.from({ length: 2001 }, (_, i) => ({
      key: `S-${i}`,
      media: [`m${i}`],
      files: [`${i}`],
    }))
    const { bodies, rendered } = fake(cards)
    await bodies()
    cards.splice(1)
    await bodies()
    expect(rendered).toHaveLength(2002)
  })
})

describe('jira-cloud on a kanban board with a backlog (D203)', () => {
  // A fake Jira: board 7 without sprints, its backlog turned on and holding K-2; K-1 and K-2 are
  // every search's hits, K-3 a task of K-2.
  // backlog: whether the feature starts on; refuse: Jira says 403 to turning it on.
  // unkeyed: K-1 and K-2 sit in a status no station is keyed to.
  const fake = ({ backlog = true, refuse = false, unkeyed = false } = {}) => {
    let state = backlog ? 'ENABLED' : 'DISABLED'
    const calls: { method: string; path: string; body?: unknown }[] = []
    const issue = (key: string, type = '10', parent?: string) => ({
      key,
      fields: {
        summary: key,
        description: null,
        status: { id: unkeyed ? '9' : '1' },
        labels: [],
        issuetype: { id: type, ...(parent === undefined ? {} : { subtask: true }) },
        project: { key: 'S' },
        ...(parent === undefined ? {} : { parent: { key: parent } }),
      },
    })
    const jira = (async (method: string, path: string, body?: unknown) => {
      calls.push({ method, path, body })
      if (path.startsWith('/rest/agile/1.0/board?')) return { values: [{ id: 7 }] }
      if (path.startsWith('/rest/agile/1.0/board/7/sprint')) throw new JiraHttpError('no', 400)
      if (path === '/rest/agile/1.0/board/7/features') {
        if (method === 'PUT') {
          if (refuse) throw new JiraHttpError('no', 403)
          state = (body as { enabling: boolean }).enabling ? 'ENABLED' : 'DISABLED'
        }
        return { features: [{ feature: 'jsw.agility.backlog', state }] }
      }
      if (path.startsWith('/rest/agile/1.0/board/7/backlog'))
        return { issues: [{ key: 'K-2' }], total: 1 }
      if (path === '/search/jql') {
        const jql = (body as { jql: string }).jql
        return {
          issues: jql.includes('subTaskIssueTypes')
            ? [issue('K-3', '11', 'K-2')]
            : [issue('K-1'), issue('K-2')],
        }
      }
      if (method === 'POST' && path === '/issue') return { key: 'K-9' }
      if (method === 'GET' && path.startsWith('/issue/K-9')) return issue('K-9')
      return {}
    }) as JiraRequest
    const tracker = createJiraTracker(
      {
        clock: { now: () => new Date(0) },
        configDir: '',
        dataDir: '',
        statuses: createStatusMap({ item: { todo: '1', done: '3' }, task: { 'to-do': '1' } }),
      },
      parseOptions({
        baseUrl: 'https://x.atlassian.net',
        email: 'e',
        apiToken: 't',
        project: 'S',
        issueTypes: { items: ['10'], task: '11' },
        dependencyLinkType: '1',
      }),
      jira,
      (() => Promise.reject(new Error('not used'))) as JiraFetch,
    )
    const posts = () => calls.filter((c) => c.method === 'POST' && c.path !== '/search/jql')
    return { tracker, posts, calls }
  }

  it("turns the board's backlog on, and says so when Jira refuses whoever souzu is (D214)", async () => {
    const off = fake({ backlog: false })
    expect(await off.tracker.sprints?.()).toBeUndefined()
    await off.tracker.enableBacklog?.()
    expect(off.calls).toContainEqual({
      method: 'PUT',
      path: '/rest/agile/1.0/board/7/features',
      body: { boardId: 7, feature: 'jsw.agility.backlog', enabling: true },
    })
    // Read again at once, not a minute later.
    expect(await off.tracker.sprints?.()).toEqual([
      { id: 'board', name: 'Board', goal: '', state: 'active', board: true },
    ])
    const refused = fake({ backlog: false, refuse: true })
    await expect(refused.tracker.enableBacklog?.()).rejects.toThrow(
      'it takes a project admin, who can turn it on under the board',
    )
  })

  it('shows the board alone, with the backlog kept off it, tasks going with their item', async () => {
    const { tracker } = fake()
    expect(await tracker.sprints?.()).toEqual([
      { id: 'board', name: 'Board', goal: '', state: 'active', board: true },
    ])
    expect((await tracker.list('item', ['todo'])).map((u) => u.ref)).toEqual(['K-1'])
    expect(await tracker.list('task', ['to-do'])).toEqual([])
    expect(await tracker.inScope?.('K-1')).toBe(true)
    expect(await tracker.inScope?.('K-2')).toBe(false)
    expect(
      (await tracker.plan?.('done'))?.map((g) => [g.sprint, g.items.map((i) => i.ref)]),
    ).toEqual([
      ['board', ['K-1']],
      [undefined, ['K-2']],
    ])
  })

  it('keeps the backlog off the board in a status no station is keyed to as well', async () => {
    const { tracker } = fake({ unkeyed: true })
    expect((await tracker.listUnkeyed?.())?.map((u) => u.ref)).toEqual(['K-1'])
  })

  it('moves items with the board-scoped calls, and keeps one made on the board there', async () => {
    const { tracker, posts } = fake()
    await tracker.moveToSprint?.(['K-2'], 'board')
    await tracker.moveToSprint?.(['K-1'], undefined)
    await tracker.createItem({ title: 'k', body: '', status: 'todo' })
    expect(posts().map((c) => [c.path, (c.body as { issues?: string[] }).issues])).toEqual([
      ['/rest/agile/1.0/board/7/issue', ['K-2']],
      ['/rest/agile/1.0/backlog/7/issue', ['K-1']],
      ['/issue', undefined],
      ['/rest/agile/1.0/board/7/issue', ['K-9']],
    ])
    await expect(tracker.moveToSprint?.(['K-1'], '41')).rejects.toBeInstanceOf(NotFound)
    expect(await tracker.closedSprints?.()).toEqual([])
  })
})

describe('jira-cloud after people changed things in Jira (D153)', () => {
  const adf = (text: string) => ({
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  })
  // A fake Jira: one board with the sprints given, S-1 in sprint `sprintOf`, O-1 in another
  // project, and nothing else.
  const fake = (active: number[], sprintOf: number | null, paragraphFields?: string[]) => {
    const asked: string[] = []
    const edited: Record<string, unknown> = {}
    const issue = (key: string, project: string) => ({
      key,
      fields: {
        summary: 's',
        description: adf('body'),
        status: { id: '9', name: '審核中' },
        labels: [],
        issuetype: { id: '10' },
        project: { key: project },
        customfield_1: adf('done when it ships'),
        customfield_2: null,
        ...edited,
      },
    })
    const jira = (async (method: string, path: string, body?: unknown) => {
      asked.push(`${method} ${path}`)
      if (method === 'PUT' && path === '/issue/S-1') {
        const { fields } = body as { fields: Record<string, unknown> }
        if ('customfield_2' in fields)
          throw new JiraHttpError(
            `400 {"errors":{"customfield_2":"Field 'customfield_2' cannot be set. It is not on the appropriate screen, or unknown."}}`,
            400,
          )
        return void Object.assign(edited, fields)
      }
      if (path.startsWith('/rest/agile/1.0/board?')) return { values: [{ id: 7 }] }
      if (path.startsWith('/rest/agile/1.0/board/7/sprint'))
        return { values: active.map((id) => ({ id, name: `S${id}`, state: 'active' })) }
      if (path.startsWith('/rest/agile/1.0/issue/S-1'))
        return { fields: { sprint: sprintOf === null ? null : { id: sprintOf } } }
      if (path === '/field')
        return [
          { id: 'customfield_1', name: 'Acceptance criteria' },
          { id: 'customfield_2', name: 'Notes' },
        ]
      if (path.startsWith('/issue/S-1?')) return issue('S-1', 'S')
      if (path.startsWith('/issue/O-1?')) return issue('O-1', 'O')
      throw new JiraHttpError('Issue does not exist', 404)
    }) as JiraRequest
    const tracker = createJiraTracker(
      {
        clock: { now: () => new Date(0) },
        configDir: '',
        dataDir: '',
        statuses: createStatusMap({ item: { todo: '1' }, task: { 'to-do': '2' } }),
      },
      parseOptions({
        baseUrl: 'https://x.atlassian.net',
        email: 'e',
        apiToken: 't',
        project: 'S',
        issueTypes: { items: ['10'], task: '11' },
        dependencyLinkType: '1',
        ...(paragraphFields === undefined ? {} : { paragraphFields }),
      }),
      jira,
      (() => Promise.reject(new Error('not used'))) as JiraFetch,
    )
    return { tracker, asked }
  }

  it('tells an item in a sprint under way from one taken out of it', async () => {
    expect(await fake([41], 41).tracker.inScope?.('S-1')).toBe(true)
    expect(await fake([41], null).tracker.inScope?.('S-1')).toBe(false)
    expect(await fake([41], 42).tracker.inScope?.('S-1')).toBe(false)
  })

  it('counts every item while no sprint is under way, without asking about the item', async () => {
    const { tracker, asked } = fake([], null)
    expect(await tracker.inScope?.('S-1')).toBe(true)
    expect(asked.some((a) => a.includes('/rest/agile/1.0/issue/'))).toBe(false)
  })

  it('tells an issue that is gone from one that is no longer souzu’s', async () => {
    const { tracker } = fake([], null)
    const gone = await tracker.get('S-9').catch((e: unknown) => e)
    expect(gone).toBeInstanceOf(NotFound)
    expect((gone as NotFound).foreign).toBe(false)
    const foreign = await tracker.get('O-1').catch((e: unknown) => e)
    expect(foreign).toBeInstanceOf(NotFound)
    expect((foreign as NotFound).foreign).toBe(true)
  })

  it('links an issue to its page on Jira', async () => {
    expect((await fake([], null).tracker.get('S-1')).url).toBe('https://x.atlassian.net/browse/S-1')
  })

  it('names a status no station is keyed to as Jira does', async () => {
    const unit = await fake([], null).tracker.get('S-1')
    expect(unit.status).toBe('9')
    expect(unit.statusName).toBe('審核中')
  })

  it('reads the paragraph fields picked under their names, an empty one to fill in', async () => {
    const { tracker, asked } = fake([], null, ['customfield_1', 'customfield_2'])
    const unit = await tracker.get('S-1')
    expect(unit.body).toBe('body')
    expect(unit.sections).toEqual([
      { id: 'customfield_1', name: 'Acceptance criteria', body: 'done when it ships' },
      { id: 'customfield_2', name: 'Notes', body: '' },
    ])
    expect(asked.find((a) => a.startsWith('GET /issue/S-1?'))).toContain(
      'customfield_1,customfield_2',
    )
    await tracker.get('S-1')
    expect(asked.filter((a) => a === 'GET /field')).toHaveLength(1)
    // None picked: no field list asked for, no sections.
    const plain = fake([], null)
    expect((await plain.tracker.get('S-1')).sections).toBeUndefined()
    expect(plain.asked).not.toContain('GET /field')
  })

  it('writes a paragraph field back, unless it changed meanwhile or is not one picked (D232)', async () => {
    // The third is a field the issue's type does not have.
    const { tracker, asked } = fake([], null, ['customfield_1', 'customfield_2', 'customfield_3'])
    const before = await tracker.get('S-1')
    expect(before.sections?.map((s) => s.id)).toEqual(['customfield_1', 'customfield_2'])
    const edit = (version: string, sections: Record<string, string>) =>
      tracker.updateItem('S-1', version, { sections })
    const after = await edit(before.version, { customfield_1: '- **fast**' })
    expect(after.body).toBe('body')
    expect(after.sections?.[0]?.body).toBe('- **fast**')
    await expect(edit(before.version, { customfield_1: 'late' })).rejects.toBeInstanceOf(
      EditConflict,
    )
    await expect(edit(after.version, { customfield_3: 'x' })).rejects.toThrow(
      'has no text field customfield_3',
    )
    await expect(edit(after.version, { customfield_2: 'x' })).rejects.toThrow(
      "Notes has to be on the screen of S-1's issue type",
    )
    expect(asked.filter((a) => a.startsWith('PUT'))).toHaveLength(2)
    expect((await edit(after.version, { customfield_1: '' })).sections?.[0]?.body).toBe('')
  })
})

// Runs against a real Jira test project only from `pnpm test:jira`, which sets SOUZU_TEST_JIRA,
// and with the JIRA_* settings in the repo-root .env (D145). `pnpm test` never touches it.
const envFile = new URL('../../../.env', import.meta.url)
if (existsSync(envFile)) process.loadEnvFile(envFile)
const env = process.env
const configured = [
  'JIRA_BASE_URL',
  'JIRA_EMAIL',
  'JIRA_API_TOKEN',
  'JIRA_TEST_PROJECT',
  'JIRA_TEST_ITEM_TYPE',
  'JIRA_TEST_ITEM_STATUSES',
  'JIRA_TEST_TASK_TYPE',
  'JIRA_TEST_TASK_STATUSES',
  'JIRA_TEST_LINK_TYPE',
].every((k) => env[k])

if (configured && env['SOUZU_TEST_JIRA'] === '1') {
  // Each test is a few round trips to Jira; several take 5 to 15 seconds.
  vi.setConfig({ testTimeout: 60_000 })
  const options = parseOptions({
    baseUrl: env['JIRA_BASE_URL'],
    email: env['JIRA_EMAIL'],
    apiToken: env['JIRA_API_TOKEN'],
    project: env['JIRA_TEST_PROJECT'],
    issueTypes: { items: [env['JIRA_TEST_ITEM_TYPE'] ?? ''], task: env['JIRA_TEST_TASK_TYPE'] },
    dependencyLinkType: env['JIRA_TEST_LINK_TYPE'],
  })
  const jiraFetch = createFetch(options)
  const jira = createClient(jiraFetch)
  // Logical status -> Jira status id, as JSON.
  const mapping = {
    item: JSON.parse(String(env['JIRA_TEST_ITEM_STATUSES'])) as Record<string, string>,
    task: JSON.parse(String(env['JIRA_TEST_TASK_STATUSES'])) as Record<string, string>,
  }
  const ctx = {
    clock: { now: () => new Date() },
    configDir: '',
    dataDir: '',
    statuses: createStatusMap(mapping),
  }

  describe('jira-cloud form', () => {
    it('looks up the ids the settings page offers from the address, the token and the project (D105)', async () => {
      const choices = await JIRA_FORM.choices?.({
        ...options,
        project: options.project.toLowerCase(),
      })
      const values = (key: string) => choices?.[key]?.map((c) => c.value)
      expect(values('issueTypes.items')).toContain(options.issueTypes.items[0])
      expect(values('issueTypes.task')).toContain(options.issueTypes.task)
      expect(values('issueTypes.items')).not.toContain(options.issueTypes.task)
      expect(values('dependencyLinkType')).toEqual([options.dependencyLinkType])
    })

    it('asks for what is missing before asking Jira', async () => {
      await expect(JIRA_FORM.choices?.({ baseUrl: options.baseUrl })).rejects.toThrow(
        'fill in project first',
      )
    })
  })

  describe("jira-cloud turning a board's backlog on (D214)", () => {
    it('turns it on with every item left on the board, and leaves the board as it found it', async () => {
      const tracker = createJiraTracker(ctx, options, jira, jiraFetch)
      const { values } = await jira<{ values: { id: number }[] }>(
        'GET',
        `/rest/agile/1.0/board?projectKeyOrId=${options.project}`,
      )
      const board = values[0]?.id
      const backlogOn = async () =>
        (
          await jira<{ features: { feature: string; state: string }[] }>(
            'GET',
            `/rest/agile/1.0/board/${board}/features`,
          )
        ).features.some((f) => f.feature === 'jsw.agility.backlog' && f.state === 'ENABLED')
      const was = await backlogOn()
      try {
        if (was)
          await jira('PUT', `/rest/agile/1.0/board/${board}/features`, {
            boardId: board,
            feature: 'jsw.agility.backlog',
            enabling: false,
          })
        await tracker.enableBacklog?.()
        expect(await backlogOn()).toBe(true)
        expect((await tracker.sprints?.())?.map((s) => s.id)).toEqual(['board'])
        const backlog = await jira<{ total: number }>(
          'GET',
          `/rest/agile/1.0/board/${board}/backlog?maxResults=1`,
        )
        expect(backlog.total).toBe(0)
      } finally {
        await jira('PUT', `/rest/agile/1.0/board/${board}/features`, {
          boardId: board,
          feature: 'jsw.agility.backlog',
          enabling: was,
        })
      }
    })
  })

  describe('jira-cloud epic plans (R4)', () => {
    it("writes an epic's span, labels and component, and reads them back", async () => {
      const tracker = createJiraTracker(ctx, options, jira, jiraFetch)
      const project = await jira<{ issueTypes: { id: string; hierarchyLevel: number }[] }>(
        'GET',
        `/project/${options.project}`,
      )
      const epicType = project.issueTypes.find((t) => t.hierarchyLevel === 1)?.id
      const made = await jira<{ key: string }>('POST', '/issue', {
        fields: {
          project: { key: options.project },
          issuetype: { id: epicType },
          summary: 'souzu roadmap contract',
          labels: ['kept'],
        },
      })
      const component = `souzu-${Date.now()}`
      try {
        await tracker.createComponent?.(component)
        expect(await tracker.components?.()).toContain(component)
        await tracker.planEpic?.(made.key, {
          start: '2027-01-04',
          end: '2027-01-22',
          addLabels: ['MVP', 'cat:CDP-Fundation'],
          addComponents: [component],
        })
        const plan = async () => (await tracker.epics?.())?.find((e) => e.ref === made.key)?.plan
        expect(await plan()).toEqual({
          start: '2027-01-04',
          end: '2027-01-22',
          labels: expect.arrayContaining(['kept', 'MVP', 'cat:CDP-Fundation']),
          components: [component],
        })
        await tracker.planEpic?.(made.key, {
          start: null,
          end: null,
          removeLabels: ['MVP'],
          addLabels: ['MMP'],
          removeComponents: [component],
        })
        const after = await plan()
        expect(after?.start).toBeNull()
        expect(after?.labels.toSorted()).toEqual(['MMP', 'cat:CDP-Fundation', 'kept'])
        expect(after?.components).toEqual([])
        expect((await tracker.roadmapDoctor?.(true))?.filter((f) => f.level === 'error')).toEqual(
          [],
        )
        const item = await tracker.createItem({ title: 'under it', body: '', status: 'refining' })
        try {
          await tracker.setEpic?.(item.ref, made.key)
          await vi.waitFor(
            async () =>
              expect(
                (await tracker.itemsUnder?.([made.key], ['refining']))?.map((i) => i.ref),
              ).toEqual([item.ref]),
            { timeout: 20_000, interval: 1_000 },
          )
          expect(await tracker.itemsUnder?.(['NOPE-1'], ['refining'])).toEqual([])
        } finally {
          await jira('DELETE', `/issue/${item.ref}`)
        }
      } finally {
        await tracker.deleteComponent?.(component).catch(() => undefined)
        await jira('DELETE', `/issue/${made.key}`)
      }
    })
  })

  describe('jira-cloud listStatuses', () => {
    it('lists, per kind, the statuses its issue type can be in, by id', async () => {
      const tracker = createJiraTracker(ctx, options, jira, jiraFetch)
      for (const kind of ['item', 'task'] as const) {
        const listed = await tracker.listStatuses?.(kind)
        expect(listed?.map((s) => s.key)).toEqual(
          expect.arrayContaining(Object.values(mapping[kind])),
        )
        expect(listed?.every((s) => s.name !== '')).toBe(true)
      }
    })

    it('names the board column a status sits in, which is what people in Jira call it', async () => {
      const listed =
        (await createJiraTracker(ctx, options, jira, jiraFetch).listStatuses?.('item')) ?? []
      const placed = listed.filter((s) => s.column !== undefined)
      expect(placed.length).toBeGreaterThan(0)
      expect(placed.every((s) => s.column !== '')).toBe(true)
    })
  })

  describe('jira-cloud doctor', () => {
    it('finds every move allowed and every status on the board, in the test project', async () => {
      const tracker = createJiraTracker(ctx, options, jira, jiraFetch)
      expect(
        await tracker.doctor?.([
          { kind: 'item', from: 'ready-to-split', to: 'split-review' },
          { kind: 'task', from: 'to-do', to: 'in-progress' },
        ]),
      ).toEqual([])
    })
  })

  describe('jira-cloud with an assignee (D133)', () => {
    it('offers the people to pick, and keeps their engine’s heartbeat apart from everyone’s', async () => {
      const people = (await JIRA_FORM.choices?.(options))?.['assignee'] ?? []
      const someone = people[0]?.value
      if (someone === undefined) throw new Error('the test project needs someone assignable')
      const theirs = createJiraTracker(ctx, { ...options, assignee: someone }, jira, jiraFetch)
      const everyone = createJiraTracker(ctx, options, jira, jiraFetch)
      expect(theirs.assignee).toBe(someone)
      expect(everyone.assignee).toBeUndefined()
      const beat = {
        engineId: 'contract-theirs',
        lastSeen: '2026-11-22T10:00:00.000Z',
        assignee: someone,
      }
      await theirs.writeHeartbeat?.(beat)
      try {
        expect(await everyone.readHeartbeats?.()).toContainEqual(beat)
        // Clearing everyone's leaves theirs: each sits under its own key.
        await everyone.writeHeartbeat?.(undefined)
        expect(await everyone.readHeartbeats?.()).toContainEqual(beat)
      } finally {
        await theirs.writeHeartbeat?.(undefined)
      }
      expect((await everyone.readHeartbeats?.())?.map((b) => b.engineId)).not.toContain(
        'contract-theirs',
      )
    })
  })

  describe('jira-cloud times (D140)', () => {
    it('reads when the issue last changed, and when its status last did, on Jira’s clock', async () => {
      const tracker = createJiraTracker(ctx, options, jira, jiraFetch)
      const item = await tracker.createItem({ title: 'times', body: '', status: 'refining' })
      try {
        expect(item.updatedAt).toBeDefined()
        const moved = await tracker.transition(item.ref, 'refining', 'in-progress')
        const changed = await tracker.lastStatusChange?.(item.ref)
        expect(changed).toBeDefined()
        expect(Date.parse(changed ?? '')).toBeGreaterThanOrEqual(Date.parse(item.updatedAt ?? ''))
        expect(Date.parse(changed ?? '')).toBeLessThanOrEqual(Date.parse(moved.updatedAt ?? ''))
      } finally {
        await jira('DELETE', `/issue/${item.ref}`)
      }
    })
  })

  describeTrackerContract('jira-cloud', () => {
    const inner = createJiraTracker(ctx, options, jira, jiraFetch)
    const created: string[] = []
    const tracker: TrackerPort = {
      ...inner,
      createItem: async (item) => {
        const unit = await inner.createItem(item)
        created.push(unit.ref)
        return unit
      },
    }
    const teardown = async (): Promise<void> => {
      // A test may have deleted its item already.
      await Promise.all(
        created.map((ref) =>
          jira('DELETE', `/issue/${ref}?deleteSubtasks=true`).catch((e: unknown) => {
            if (!(e instanceof JiraHttpError && e.status === 404)) throw e
          }),
        ),
      )
    }
    return Promise.resolve({ tracker, teardown })
  })
} else {
  describe('TrackerPort contract: jira-cloud', () => {
    it.skip('needs JIRA_* settings in the repo-root .env', () => {})
  })
}

describe('jira-cloud making epics (D233)', () => {
  const fake = (types = [{ id: '5', hierarchyLevel: 1 }]) => {
    let now = 0
    const epics = new Map<string, string>()
    // What the search has caught up with; the issues themselves are never behind.
    let searchable = new Map<string, string>()
    const read = (key: string, summary: string, type = '5') => ({
      key,
      fields: { summary, issuetype: { id: type }, project: { key: 'S' } },
    })
    const jira = (async (method: string, path: string, body?: unknown) => {
      if (path === '/project/S') return { issueTypes: types }
      if (path === '/field') return []
      if (path === '/search/jql')
        return { issues: [...searchable].map(([key, summary]) => read(key, summary)) }
      const { summary } = (body as { fields?: { summary: string } } | undefined)?.fields ?? {}
      if (method === 'POST') {
        const key = `S-${epics.size + 1}`
        epics.set(key, summary ?? '')
        return { key }
      }
      const key = /^\/issue\/([^?]+)/.exec(path)?.[1] ?? ''
      if (key === 'S-90') return read(key, 'a story', '10')
      if (!epics.has(key)) throw new JiraHttpError('gone', 404)
      if (method === 'PUT') return void epics.set(key, summary ?? '')
      if (method === 'DELETE') return void epics.delete(key)
      return read(key, epics.get(key) ?? '')
    }) as JiraRequest
    const tracker = createJiraTracker(
      {
        clock: { now: () => new Date(now) },
        configDir: '',
        dataDir: '',
        statuses: createStatusMap({ item: { todo: '1' }, task: { 'to-do': '2' } }),
      },
      parseOptions({
        baseUrl: 'https://x.atlassian.net',
        email: 'e',
        apiToken: 't',
        project: 'S',
        issueTypes: { items: ['10'], task: '11' },
        dependencyLinkType: '1',
      }),
      jira,
      (() => Promise.reject(new Error('not used'))) as JiraFetch,
    )
    const listed = async () => (await tracker.epics?.())?.map((e) => [e.ref, e.title])
    return {
      tracker,
      listed,
      later: () => {
        now += 61_000
        searchable = new Map(epics)
      },
    }
  }

  it('makes, renames and deletes one, seen at once though the search lags', async () => {
    const { tracker, listed, later } = fake()
    expect(await tracker.createEpic?.(' Billing ')).toEqual({ ref: 'S-1', title: 'Billing' })
    expect(await listed()).toEqual([['S-1', 'Billing']])
    later()
    expect(await listed()).toEqual([['S-1', 'Billing']])
    await tracker.renameEpic?.('S-1', 'Money')
    expect(await listed()).toEqual([['S-1', 'Money']])
    await tracker.deleteEpic?.('S-1')
    expect(await listed()).toEqual([])
  })

  it('refuses a blank name, an issue that is no epic, and a project without epics', async () => {
    const { tracker } = fake()
    await expect(tracker.createEpic?.(' ')).rejects.toThrow('an epic needs a title')
    await expect(tracker.deleteEpic?.('S-90')).rejects.toBeInstanceOf(NotFound)
    await expect(tracker.renameEpic?.('S-91', 'x')).rejects.toBeInstanceOf(NotFound)
    await expect(fake([]).tracker.createEpic?.('x')).rejects.toThrow('has no epic issue type')
  })
})

describe('jira-cloud with several issue types for items (D152)', () => {
  // Story (10) and Task (12) are items; Subtask (11) and Spike (13) are sub-task types.
  const fake = (workflows = 1) => {
    const searched: string[] = []
    const fieldsAsked: string[] = []
    let offScreen = false
    const posted: { path: string; body: unknown }[] = []
    const put: { path: string; body: unknown }[] = []
    const issue = (key: string, type: string, subtask: boolean) => ({
      key,
      fields: {
        summary: 's',
        description: null,
        status: { id: '1' },
        labels: [],
        issuetype: { id: type, subtask },
        project: { key: 'S' },
        updated: '2026-12-04T07:00:00.000+0000',
      },
    })
    const issues: Record<string, ReturnType<typeof issue>> = {
      'S-1': issue('S-1', '12', false),
      'S-2': issue('S-2', '13', true),
      'S-3': issue('S-3', '20', false),
    }
    const jira = (async (method: string, path: string, body?: unknown) => {
      if (path === '/project/S')
        return {
          id: '100',
          style: 'next-gen',
          issueTypes: [
            { id: '5', hierarchyLevel: 1 },
            { id: '10', hierarchyLevel: 0 },
          ],
        }
      if (path === '/project/S/statuses')
        return [
          {
            id: '10',
            name: 'Story',
            statuses: [
              { id: '1', name: 'To Do' },
              { id: '2', name: '審核中', untranslatedName: 'In Review' },
            ],
          },
          { id: '12', name: 'Task', statuses: [{ id: '1', name: 'To Do' }] },
          { id: '11', statuses: [{ id: '1', name: 'To Do' }] },
        ]
      if (path.startsWith('/rest/agile/1.0/board')) return { values: [] }
      if (path === '/search/jql') {
        const { jql } = body as { jql: string }
        searched.push(jql)
        if (jql.includes('statusCategory != Done')) {
          fieldsAsked.push(...(body as { fields: string[] }).fields)
          return {
            issues: [
              {
                key: 'S-8',
                fields: {
                  summary: 'Billing',
                  customfield_15: '2027-01-04',
                  duedate: '2027-01-22',
                  labels: ['MVP', 'cat:CDP'],
                  components: [{ name: 'Web' }],
                },
              },
            ],
          }
        }
        return { issues: [] }
      }
      // The site is in Chinese: Start date shows translated.
      if (path === '/field')
        return [
          {
            id: 'customfield_15',
            name: '開始日期',
            untranslatedName: 'Start date',
            schema: { custom: 'com.atlassian.jira.plugin.system.customfieldtypes:datepicker' },
          },
          { id: 'duedate', name: '截止日期' },
          { id: 'labels', name: '標籤' },
        ]
      if (method === 'PUT' && /^\/issue\/S-\d+$/.test(path)) {
        put.push({ path, body })
        if (offScreen)
          throw new JiraHttpError(
            `Jira PUT ${path} failed: 400 {"errors":{"customfield_15":"Field 'customfield_15' cannot be set. It is not on the appropriate screen, or unknown."}}`,
            400,
          )
        return undefined
      }
      if (path.startsWith('/issue/createmeta/S/issuetypes/5'))
        return { fields: [{ fieldId: 'duedate' }, { fieldId: 'labels' }] }
      if (path.startsWith('/mypermissions'))
        return { permissions: { ADMINISTER_PROJECTS: { havePermission: false } } }
      if (path === '/project/S/components') return [{ id: '77', name: 'Web' }]
      if (path.startsWith('/component')) {
        put.push({ path: `${method} ${path}`, body })
        return undefined
      }
      if (path.startsWith('/workflows?expand'))
        return {
          statuses: [],
          workflows: Array.from({ length: workflows }, (_, i) => ({
            id: `w${i}`,
            version: {},
            statuses: [],
            transitions: [],
          })),
        }
      if (method === 'POST' && path === '/issue') {
        posted.push({ path, body })
        return { key: 'S-1' }
      }
      if (/^\/issue\/S-\d+\/transitions$/.test(path)) return { transitions: [] }
      const key = /^\/issue\/(S-\d+)/.exec(path)?.[1]
      if (method === 'GET' && key !== undefined && issues[key]) return issues[key]
      throw new Error(`unexpected ${method} ${path}`)
    }) as JiraRequest
    const tracker = createJiraTracker(
      {
        clock: { now: () => new Date(0) },
        configDir: '',
        dataDir: '',
        statuses: createStatusMap({ item: { todo: '1', review: '2' }, task: { 'to-do': '1' } }),
      },
      parseOptions({
        baseUrl: 'https://x.atlassian.net',
        email: 'e',
        apiToken: 't',
        project: 'S',
        issueTypes: { items: ['10', '12'], task: '11' },
        dependencyLinkType: '1',
      }),
      jira,
      (() => Promise.reject(new Error('not used'))) as JiraFetch,
    )
    return {
      tracker,
      searched,
      posted,
      put,
      issues,
      fieldsAsked,
      offScreenFromNowOn: () => {
        offScreen = true
      },
    }
  }

  it('lists items of every type picked, and tasks of every sub-task type', async () => {
    const { tracker, searched } = fake()
    await tracker.list('item', ['todo'])
    await tracker.list('task', ['to-do'])
    expect(searched[0]).toContain('issuetype in (10, 12)')
    expect(searched[1]).toContain('issuetype in subTaskIssueTypes()')
  })

  it('offers the open epics by hierarchy, whatever the site calls them (D184)', async () => {
    const { tracker, searched } = fake()
    expect((await tracker.epics?.())?.map((e) => ({ ref: e.ref, title: e.title }))).toEqual([
      { ref: 'S-8', title: 'Billing' },
    ])
    expect(searched.at(-1)).toBe(
      'project = "S" AND issuetype in (5) AND statusCategory != Done ORDER BY created DESC',
    )
  })

  it('finds every item under epics in one search, and nothing but keys goes into it (D221)', async () => {
    const { tracker, searched } = fake()
    await tracker.itemsUnder?.(['S-8', 'S-9', 'S-1) OR project = "X'], ['todo'])
    expect(searched).toEqual([
      'project = "S" AND issuetype in (10, 12) AND parent in (S-8, S-9) AND status in (1) ORDER BY Rank ASC',
    ])
    expect(await tracker.itemsUnder?.([], ['todo'])).toEqual([])
    expect(searched).toHaveLength(1)
  })

  it("reads an epic's plan, finding Start date by its untranslated name (R4)", async () => {
    const { tracker, fieldsAsked } = fake()
    expect((await tracker.epics?.())?.[0]?.plan).toEqual({
      start: '2027-01-04',
      end: '2027-01-22',
      labels: ['MVP', 'cat:CDP'],
      components: ['Web'],
    })
    expect(fieldsAsked).toContain('customfield_15')
  })

  it('writes the span as fields, labels and components one by one (R4)', async () => {
    const { tracker, put } = fake()
    await tracker.planEpic?.('S-8', {
      start: '2027-01-11',
      end: null,
      addLabels: ['MMP'],
      removeLabels: ['MVP'],
      addComponents: ['App'],
      removeComponents: ['Web'],
    })
    expect(put).toEqual([
      {
        path: '/issue/S-8',
        body: {
          fields: { customfield_15: '2027-01-11', duedate: null },
          update: {
            labels: [{ remove: 'MVP' }, { add: 'MMP' }],
            components: [{ remove: { name: 'Web' } }, { add: { name: 'App' } }],
          },
        },
      },
    ])
    await expect(tracker.planEpic?.('X-1', { end: null })).rejects.toBeInstanceOf(NotFound)
  })

  it('names a field the epic screen lacks, and what the roadmap needs there (R4)', async () => {
    const { tracker, offScreenFromNowOn } = fake()
    offScreenFromNowOn()
    await expect(tracker.planEpic?.('S-8', { start: '2027-01-11' })).rejects.toThrow(
      "Jira refused S-8: 開始日期 not on the epic's edit screen",
    )
    expect((await tracker.roadmapDoctor?.(true))?.map((f) => [f.level, f.message])).toEqual([
      [
        'warning',
        "the epic's screen in S has no 開始日期 (customfield_15): the roadmap cannot write it; add it to the screen in Jira",
      ],
      [
        'error',
        "souzu's Jira account needs Administer projects on S to make components for the roadmap's categories",
      ],
    ])
  })

  it('makes, renames and deletes components by name (R4)', async () => {
    const { tracker, put } = fake()
    expect(await tracker.components?.()).toEqual(['Web'])
    await tracker.createComponent?.('App')
    await tracker.renameComponent?.('Web', 'Site')
    await tracker.deleteComponent?.('Web')
    await expect(tracker.renameComponent?.('Nope', 'x')).rejects.toBeInstanceOf(NotFound)
    expect(put).toEqual([
      { path: 'POST /component', body: { name: 'App', project: 'S' } },
      { path: 'PUT /component/77', body: { name: 'Site' } },
      { path: 'DELETE /component/77', body: undefined },
    ])
  })

  it('puts an item under an epic by its parent, and takes it out (D184)', async () => {
    const { tracker, put } = fake()
    await tracker.setEpic?.('S-1', 'S-8')
    await tracker.setEpic?.('S-1', undefined)
    expect(put).toEqual([
      { path: '/issue/S-1', body: { fields: { parent: { key: 'S-8' } } } },
      { path: '/issue/S-1', body: { fields: { parent: null } } },
    ])
  })

  it('reads the epic an item sits under, with its summary (D172)', async () => {
    const { tracker, issues } = fake()
    Object.assign(issues['S-1']!.fields, {
      parent: { key: 'S-8', fields: { summary: 'Billing' } },
    })
    expect((await tracker.get('S-1')).epic).toEqual({ ref: 'S-8', title: 'Billing' })
    expect((await tracker.get('S-2')).epic).toBeUndefined()
  })

  it('reads an item of the second type, and a sub-task of another type as a task', async () => {
    const { tracker } = fake()
    expect((await tracker.get('S-1')).kind).toBe('item')
    expect((await tracker.get('S-2')).kind).toBe('task')
    await expect(tracker.get('S-3')).rejects.toThrow()
  })

  it('offers every status an item type has, saying which types lack it, and makes a new item as the first type', async () => {
    const { tracker, posted } = fake()
    expect(await tracker.listStatuses?.('item')).toEqual([
      { key: '1', name: 'To Do' },
      { key: '2', name: '審核中', aliases: ['In Review'], missingOn: ['Task'] },
    ])
    await tracker.createItem({ title: 's', body: '', status: 'todo' })
    expect(posted[0]?.body).toMatchObject({ fields: { issuetype: { id: '10' } } })
  })

  it('says which statuses an item can never be in, and refuses the move in words (D225)', async () => {
    const { tracker } = fake()
    expect((await tracker.get('S-1')).lacks).toEqual(['review'])
    await expect(tracker.transition('S-1', 'todo', 'review')).rejects.toThrow(
      "S-1 is a Task, and Jira's workflow for Task has no 審核中",
    )
  })

  it('will not push when the item types use workflows of their own', async () => {
    const { tracker } = fake(2)
    await expect(tracker.pushStatuses?.([], true)).rejects.toThrow(
      'the issue types for items use 2 workflows in S',
    )
  })
})

describe('jira-cloud pushes the stations and task statuses (D149)', () => {
  // A team-managed project holding To Do and Ready to Split; a push adds what it lacks.
  // board: with a board that gives every status held a column of its name.
  const fake = ({ board = false } = {}) => {
    const statuses = [
      { id: '1', name: 'To Do', statusCategory: 'TODO', statusReference: '1' },
      { id: '2', name: 'Ready to Split', statusCategory: 'IN_PROGRESS', statusReference: '2' },
    ]
    const held = ['1', '2']
    const made: string[] = []
    const jira = (async (method: string, path: string, body?: unknown) => {
      if (path === '/project/S') return { id: '100', style: 'next-gen', issueTypes: [] }
      if (path.startsWith('/workflows?expand'))
        return {
          statuses,
          workflows: [
            {
              id: 'w',
              version: {},
              statuses: held.map((id) => ({ statusReference: id })),
              transitions: [],
            },
          ],
        }
      if (path === '/workflows/update') {
        const { statuses: sent } = body as { statuses: { name: string; statusReference: string }[] }
        for (const st of sent.filter((s) => !held.includes(s.statusReference))) {
          const id = String(900 + made.length)
          made.push(st.name)
          statuses.push({ id, name: st.name, statusCategory: 'IN_PROGRESS', statusReference: id })
          held.push(id)
        }
        return {}
      }
      if (path.startsWith('/rest/agile/1.0/board?'))
        return { values: board ? [{ id: 7, name: 'S board' }] : [] }
      if (path === '/rest/agile/1.0/board/7/configuration')
        return {
          columnConfig: { columns: statuses.map(({ id, name }) => ({ name, statuses: [{ id }] })) },
        }
      if (path === '/project/S/statuses')
        return [
          { id: '10', name: 'Task', statuses: statuses.map(({ id, name }) => ({ id, name })) },
        ]
      throw new Error(`unexpected ${method} ${path}`)
    }) as JiraRequest
    const tracker = createJiraTracker(
      {
        clock: { now: () => new Date(0) },
        configDir: '',
        dataDir: '',
        statuses: createStatusMap({ item: {}, task: {} }),
      },
      parseOptions({
        baseUrl: 'https://x.atlassian.net',
        email: 'e',
        apiToken: 't',
        project: 'S',
        issueTypes: { items: ['10'], task: '11' },
        dependencyLinkType: '1',
      }),
      jira,
      (() => Promise.reject(new Error('not used'))) as JiraFetch,
    )
    return { tracker, made }
  }
  const stations = [
    { kind: 'item' as const, id: 'to-do', name: 'To Do', category: 'todo' as const },
    {
      kind: 'item' as const,
      id: 'ready-to-split',
      name: 'Ready to Split',
      category: 'in-progress' as const,
    },
    { kind: 'item' as const, id: 'in-review', name: 'In Review', category: 'in-progress' as const },
    { kind: 'task' as const, id: 'to-do', name: 'To Do', category: 'todo' as const },
    { kind: 'task' as const, id: 'in-review', name: 'In Review', category: 'in-progress' as const },
    { kind: 'task' as const, id: 'manual', name: 'Manual', category: 'in-progress' as const },
  ]

  it('keys every one, matched by name or made, and makes a shared name once', async () => {
    const { tracker, made } = fake()
    const pushed = await tracker.pushStatuses?.(stations, false)
    expect(made).toEqual(['In Review', 'Manual'])
    expect(pushed?.keys).toEqual([
      { kind: 'item', id: 'to-do', key: '1' },
      { kind: 'item', id: 'ready-to-split', key: '2' },
      { kind: 'item', id: 'in-review', key: '900' },
      { kind: 'task', id: 'to-do', key: '1' },
      { kind: 'task', id: 'in-review', key: '900' },
      { kind: 'task', id: 'manual', key: '901' },
    ])
    expect(pushed?.added).toEqual([
      { name: 'In Review', key: '900' },
      { name: 'Manual', key: '901' },
    ])
  })

  it('shows the columns as the push left them, though they were read a moment before', async () => {
    const { tracker } = fake({ board: true })
    await tracker.listStatuses?.('item')
    await tracker.pushStatuses?.(stations, false)
    expect((await tracker.listStatuses?.('item'))?.map((s) => s.column)).toEqual([
      'To Do',
      'Ready to Split',
      'In Review',
      'Manual',
    ])
  })

  it('previews what it would add, and the keys it can already tell, without changing Jira', async () => {
    const { tracker, made } = fake()
    const preview = await tracker.pushStatuses?.(stations, true)
    expect(made).toEqual([])
    expect(preview?.added).toEqual([{ name: 'In Review' }, { name: 'Manual' }])
    expect(preview?.keys.map((k) => `${k.kind} ${k.id}`)).toEqual([
      'item to-do',
      'item ready-to-split',
      'task to-do',
    ])
  })
})
