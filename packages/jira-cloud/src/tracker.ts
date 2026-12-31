import {
  BOARD_SPRINT,
  EditConflict,
  Forbidden,
  InvalidInput,
  MAX_ATTACHMENT_BYTES,
  NotFound,
  StatusConflict,
  type Attachment,
  type Comment,
  type CommentAuthor,
  type CommentKind,
  type Dependency,
  type Epic,
  type DoctorFinding,
  type Heartbeat,
  type Kind,
  type Origin,
  type PluginContext,
  type Ref,
  type Sprint,
  type SprintMove,
  type SprintGroup,
  type SprintPatch,
  type StatusPush,
  type TrackerPort,
  type WorkUnit,
} from '@souzu/core'
import { createHash, randomUUID } from 'node:crypto'
import {
  adfToMarkdown,
  markdownToAdf,
  mediaIds,
  mediaMapFrom,
  type AdfDoc,
  type MediaMap,
} from './adf'
import { JiraHttpError, type JiraFetch, type JiraRequest } from './client'
import type { JiraOptions } from './options'

// A project property: Jira keeps it with the project, outside any issue (D66).
const HEARTBEAT = 'souzu.heartbeat'
const KINDS: readonly Kind[] = ['item', 'task']

interface JiraWorkflow {
  name: string
  statuses: { statusReference: string }[]
  // GLOBAL: from any status. DIRECTED: from the ones its links name.
  transitions: {
    type: 'GLOBAL' | 'DIRECTED' | 'INITIAL'
    toStatusReference: string
    links?: { fromStatusReference: string }[]
  }[]
}

// Whether the workflow lets an issue in `from` go to `to`.
export function allowsMove(workflow: JiraWorkflow, from: string, to: string): boolean {
  return workflow.transitions.some(
    (t) =>
      t.toStatusReference === to &&
      (t.type === 'GLOBAL' ||
        (t.type === 'DIRECTED' && (t.links ?? []).some((l) => l.fromStatusReference === from))),
  )
}

// Whether a board's status ids, column by column, follow `order`. Ids it does not name, task
// statuses among them, may sit anywhere.
function inOrder(shown: readonly string[], order: readonly string[]): boolean {
  const seen = shown.filter((id) => order.includes(id))
  return seen.every((id, i) => i === 0 || order.indexOf(seen[i - 1] ?? '') < order.indexOf(id))
}

const FIELDS = [
  'summary',
  'description',
  'status',
  'labels',
  'issuetype',
  'project',
  'attachment',
  'parent',
  'subtasks',
  'issuelinks',
  'assignee',
  'updated',
  'duedate',
]

interface JiraAttachment {
  id: string
  filename: string
  mimeType: string
  size: number
  created: string
}

interface Issue {
  key: string
  fields: {
    summary: string
    description: AdfDoc | null
    status: { id: string; name?: string }
    updated?: string
    duedate?: string | null
    labels: string[]
    issuetype: { id: string; subtask?: boolean }
    project: { key: string }
    attachment: JiraAttachment[]
    // An item's parent is its epic, read with its summary; a sub-task's is its item.
    parent?: { key: string; fields?: { summary?: string } }
    // Read straight off the issue, so a sub-task shows here the moment it exists; a search
    // for it may lag (D54).
    subtasks?: { key: string }[]
    // As seen from this issue: inwardIssue is the other end of an "is blocked by".
    issuelinks?: { type: { id: string }; inwardIssue?: { key: string } }[]
    assignee?: { accountId: string; displayName: string } | null
  }
  renderedFields?: Record<string, string | null | undefined>
  properties?: Record<string, unknown>
}

// The paragraph fields picked on the tracker page (D153), read off the issue by id.
type WithParagraphs = Issue & { fields: Record<string, unknown> }

interface EpicIssue {
  key: string
  fields: Record<string, unknown> & {
    summary: string
    duedate?: string | null
    labels?: string[]
    components?: { name: string }[]
  }
}
// Issues whose images' attachments are remembered; the one read longest ago makes way.
const IMAGES_KEPT = 2000
// How long a search can go on missing a write; seconds, as seen (D54).
const SEARCH_CATCHES_UP = 60_000

interface JiraComment {
  id: string
  author?: { displayName?: string }
  body: AdfDoc
  created: string
  renderedBody?: string
  properties?: { key: string; value: unknown }[]
}

// Jira's `updated` also moves when someone comments or attaches a file, which would make an
// edit started before an upload look stale. The version is the content an edit overwrites.
function versionOf(issue: Issue, paragraphs: readonly string[]): string {
  const { fields } = issue as WithParagraphs
  return createHash('sha256')
    .update(
      JSON.stringify([
        fields.summary,
        fields.description,
        fields.status.id,
        ...paragraphs.map((id) => fields[id] ?? null),
      ]),
    )
    .digest('base64url')
    .slice(0, 16)
}

// Agent and engine comments carry this property; a comment without it was written by a
// person, in souzu or straight in Jira (D61).
const PROPERTY = 'souzu'

const authorNameOf = (souzu?: string, jira?: string): { authorName?: string } =>
  souzu ? { authorName: souzu } : jira ? { authorName: jira } : {}

// Jira shows every comment as the token's owner, so agent and engine comments also start
// with a visible line saying who wrote them. Reading strips it back off.
const prefixOf = (author: CommentAuthor, kind: CommentKind): string =>
  `souzu · ${author}${kind === 'note' ? '' : ` · ${kind}`}`

const toAttachment = (target: string, a: JiraAttachment): Attachment => ({
  id: String(a.id),
  target,
  filename: a.filename,
  mimeType: a.mimeType,
  size: a.size,
  createdAt: a.created,
})

export function createJiraTracker(
  ctx: PluginContext,
  options: JiraOptions,
  jira: JiraRequest,
  jiraFetch: JiraFetch,
): TrackerPort {
  const paragraphs = options.paragraphFields ?? []
  const readFields = [...FIELDS, ...paragraphs]
  // What an issue is read with: those, and the field its board estimates in.
  const askedFields = async (): Promise<string[]> => {
    const estimate = await estimateField()
    return estimate === undefined ? readFields : [...readFields, estimate]
  }
  const getIssue = async (key: string, rendered = false): Promise<Issue> =>
    jira(
      'GET',
      `/issue/${key}?fields=${(await askedFields()).join(',')}&properties=${PROPERTY}${rendered ? '&expand=renderedFields' : ''}`,
    )

  // A field's name changes rarely and only shows in Jira's field list, read once per tracker:
  // saving the tracker page makes a new one, which reads it again.
  type JiraField = {
    id: string
    name: string
    untranslatedName?: string
    schema?: { custom?: string }
  }
  let fieldList: Promise<JiraField[]> | undefined
  function fields(): Promise<JiraField[]> {
    if (fieldList !== undefined) return fieldList
    const read = jira<JiraField[]>('GET', '/field')
    fieldList = read
    read.catch(() => {
      if (fieldList === read) fieldList = undefined
    })
    return read
  }
  const namesOfFields = async (): Promise<Map<string, string>> =>
    new Map((await fields()).map((f) => [f.id, f.name]))
  // Jira's Start date (R4), by the name it has before translation: a site in another language
  // shows it as 開始日期. undefined on a site without it.
  const startField = async (): Promise<string | undefined> =>
    (await fields()).find(
      (f) =>
        (f.untranslatedName ?? f.name) === 'Start date' &&
        f.schema?.custom?.endsWith(':datepicker') === true,
    )?.id

  // The paragraph fields picked, an empty one too, for a person to fill in (D232). A field Jira
  // leaves off the answer is not one the issue's type has.
  async function sectionsOf(
    issue: Issue,
    imagesOf: (field: string, doc: AdfDoc | null) => Promise<MediaMap>,
  ): Promise<{ id: string; name: string; body: string }[]> {
    const { fields } = issue as WithParagraphs
    const held = paragraphs.filter((id) => fields[id] !== undefined)
    if (held.length === 0) return []
    const names = await namesOfFields()
    return Promise.all(
      held.map(async (id) => {
        const doc = fields[id] as AdfDoc | null
        return { id, name: names.get(id) ?? id, body: adfToMarkdown(doc, await imagesOf(id, doc)) }
      }),
    )
  }

  const kindOf = (issue: Issue): Kind | undefined =>
    options.issueTypes.items.includes(issue.fields.issuetype.id)
      ? 'item'
      : issue.fields.issuetype.subtask === true
        ? 'task'
        : undefined
  // Every sub-task is a task, whichever sub-task type made it (D152).
  const typeIn = (kind: Kind): string =>
    kind === 'item'
      ? `issuetype in (${options.issueTypes.items.join(', ')})`
      : 'issuetype in subTaskIssueTypes()'
  // The issue types a kind's statuses come from: a task's are those of the type new ones are.
  const typesOf = (kind: Kind): readonly string[] =>
    kind === 'item' ? options.issueTypes.items : [options.issueTypes.task]

  // The project's epic issue types: the level above its items.
  async function epicTypes(): Promise<string[]> {
    const project = await jira<{ issueTypes?: { id: string; hierarchyLevel?: number }[] }>(
      'GET',
      `/project/${options.project}`,
    )
    return (project.issueTypes ?? []).filter((t) => t.hierarchyLevel === 1).map((t) => t.id)
  }

  // Epics changed here a moment ago, and when.
  const touched = new Map<string, number>()
  const titled = (title: string): string => {
    const name = title.trim()
    if (name === '') throw new InvalidInput('an epic needs a title')
    return name
  }
  async function assertEpic(ref: string): Promise<void> {
    const types = await epicTypes()
    const issue = await getIssue(ref).catch((e: unknown) => {
      if (e instanceof JiraHttpError && e.status === 404) return undefined
      throw e
    })
    if (
      issue === undefined ||
      issue.fields.project.key !== options.project ||
      !types.includes(issue.fields.issuetype.id)
    )
      throw new NotFound(`${ref} is not an epic in ${options.project}`)
  }

  const projectComponents = (): Promise<{ id: string; name: string }[]> =>
    jira('GET', `/project/${options.project}/components`)

  // The names of the fields Jira says are off the screen, for a person to find them there.
  async function offScreen(ids: readonly string[], message: string): Promise<string> {
    const names = await namesOfFields()
    const named = ids.filter((id) => message.includes(id)).map((id) => names.get(id) ?? id)
    return named.length > 0 ? named.join(' and ') : 'a field'
  }

  // An issue outside the project or of a type souzu does not use is not ours.
  async function getUnit(key: string): Promise<Issue> {
    let issue: Issue
    try {
      issue = await getIssue(key)
    } catch (e) {
      if (e instanceof JiraHttpError && e.status === 404)
        throw new NotFound(`${key} does not exist`)
      throw e
    }
    if (issue.fields.project.key !== options.project || kindOf(issue) === undefined)
      throw new NotFound(`${key} is not a souzu item or task in ${options.project}`, {
        foreign: true,
      })
    return issue
  }

  async function getItem(key: string): Promise<Issue> {
    const issue = await getUnit(key)
    if (kindOf(issue) !== 'item') throw new NotFound(`${key} is not an item`)
    return issue
  }

  async function search(jql: string): Promise<Issue[]> {
    const issues: Issue[] = []
    const fields = await askedFields()
    let nextPageToken: string | undefined
    do {
      const page = await jira<{ issues: Issue[]; nextPageToken?: string }>('POST', '/search/jql', {
        jql,
        fields,
        properties: [PROPERTY],
        maxResults: 100,
        ...(nextPageToken === undefined ? {} : { nextPageToken }),
      })
      issues.push(...page.issues)
      nextPageToken = page.nextPageToken
    } while (nextPageToken !== undefined)
    return issues
  }

  // Bulk fetch reads the issues themselves; a search, even `key in (...)`, can miss one made
  // a moment ago (D54). Ordered as the parent lists them, which is creation order.
  async function childIssues(item: string): Promise<Issue[]> {
    const keys = ((await getItem(item)).fields.subtasks ?? []).map((t) => t.key)
    const issues: Issue[] = []
    for (let i = 0; i < keys.length; i += 100) {
      const page = await jira<{ issues: Issue[] }>('POST', '/issue/bulkfetch', {
        issueIdsOrKeys: keys.slice(i, i + 100),
        fields: await askedFields(),
        properties: [PROPERTY],
      })
      issues.push(...page.issues)
    }
    return issues
      .filter((issue) => kindOf(issue) === 'task')
      .sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key))
  }

  // By issue and field, the maps rendering gave, each good for the text and attachments it was
  // made from. A list reads every card, and without this renders each one with an image again.
  const images = new Map<string, { from: string; map: MediaMap }>()
  const madeFrom = (issue: Issue, field: string): string =>
    createHash('sha256')
      .update(
        JSON.stringify([
          (issue as WithParagraphs).fields[field],
          issue.fields.attachment.map((a) => [a.id, a.filename]),
        ]),
      )
      .digest('base64url')
  function keptImages(at: string, from: string): MediaMap | undefined {
    const kept = images.get(at)
    if (kept === undefined) return undefined
    images.delete(at)
    if (kept.from !== from) return undefined
    images.set(at, kept)
    return kept.map
  }
  function keepImages(at: string, from: string, map: MediaMap): void {
    images.delete(at)
    images.set(at, { from, map })
    const [oldest] = images.keys()
    if (images.size > IMAGES_KEPT && oldest !== undefined) images.delete(oldest)
  }

  async function toWorkUnit(issue: Issue): Promise<WorkUnit> {
    const description = issue.fields.description
    // Rendering costs Jira a pass over the issue, so it is asked for only when there are images,
    // and once for all its fields.
    let rendered = issue.renderedFields === undefined ? undefined : Promise.resolve(issue)
    const imagesOf = async (field: string, doc: AdfDoc | null): Promise<MediaMap> => {
      const ids = mediaIds(doc)
      if (ids.length === 0) return new Map()
      const at = `${issue.key} ${field}`
      const from = madeFrom(issue, field)
      const kept = keptImages(at, from)
      if (kept !== undefined) return kept
      rendered ??= getIssue(issue.key, true)
      const answer = await rendered
      const map = mediaMapFrom(answer.renderedFields?.[field], issue.fields.attachment, [doc])
      // Edited since it was listed, the images rendered may be others.
      if (ids.every((id) => map.has(id)) && madeFrom(answer, field) === from)
        keepImages(at, from, map)
      return map
    }
    const mediaMap = await imagesOf('description', description)
    const key = issue.fields.status.id
    const kind = kindOf(issue) ?? 'item'
    // A sub-task made in Jira by hand carries no property: a person's.
    const origin = (issue.properties?.[PROPERTY] as { origin?: Origin } | undefined)?.origin
    const status = ctx.statuses.fromTracker(kind, key)
    const sections = await sectionsOf(issue, imagesOf)
    const lacks = kind === 'item' ? await lacksOf(issue.fields.issuetype.id) : []
    const estimateIn = kind === 'item' ? await estimateField() : undefined
    const estimate =
      estimateIn === undefined ? undefined : (issue as WithParagraphs).fields[estimateIn]
    return {
      ref: issue.key,
      kind,
      ...(kind === 'task' && issue.fields.parent ? { parent: issue.fields.parent.key } : {}),
      ...(kind === 'item' && issue.fields.parent
        ? {
            epic: {
              ref: issue.fields.parent.key,
              title: issue.fields.parent.fields?.summary ?? issue.fields.parent.key,
            },
          }
        : {}),
      title: issue.fields.summary,
      body: adfToMarkdown(description, mediaMap),
      url: `${options.baseUrl}/browse/${issue.key}`,
      ...(sections.length === 0 ? {} : { sections }),
      status: status ?? key,
      ...(status === undefined && issue.fields.status.name !== undefined
        ? { statusName: issue.fields.status.name }
        : {}),
      ...(lacks.length === 0 ? {} : { lacks }),
      ...(kind === 'item' && typeof issue.fields.duedate === 'string'
        ? { dueDate: issue.fields.duedate }
        : {}),
      ...(typeof estimate === 'number' ? { estimate } : {}),
      labels: issue.fields.labels,
      ...(issue.fields.assignee
        ? {
            assignee: issue.fields.assignee.accountId,
            assigneeName: issue.fields.assignee.displayName,
          }
        : {}),
      ...(kind === 'task' ? { origin: origin ?? 'human' } : {}),
      version: versionOf(issue, paragraphs),
      ...(issue.fields.updated === undefined ? {} : { updatedAt: issue.fields.updated }),
    }
  }

  // Jira embeds an image by its media id, which only shows in the URL an attachment's
  // download redirects to. Not a documented API: if it stops appearing, saving an image
  // fails with this error and nothing is written (D61).
  function mediaResolver(issue: Issue): (attachmentId: string) => Promise<string> {
    return async (attachmentId) => {
      if (!issue.fields.attachment.some((a) => String(a.id) === attachmentId))
        throw new InvalidInput(`${issue.key} has no attachment ${attachmentId}`)
      const res = await jiraFetch(`/attachment/content/${attachmentId}`, {
        redirect: 'manual',
        headers: { Accept: '*/*' },
      })
      const id = /\/file\/([0-9a-f-]{36})\//.exec(res.headers.get('location') ?? '')?.[1]
      if (id === undefined)
        throw new Error(`Jira did not reveal the media id of attachment ${attachmentId}`)
      return id
    }
  }

  async function moveTo(key: string, statusId: string, typeId?: string): Promise<void> {
    const { transitions } = await jira<{ transitions: { id: string; to: { id: string } }[] }>(
      'GET',
      `/issue/${key}/transitions`,
    )
    const transition = transitions.find((t) => t.to.id === statusId)
    if (transition === undefined) {
      const types = await projectTypes(300_000).catch((): Layout['types'] => [])
      const name =
        types.flatMap((t) => t.statuses).find((s) => s.id === statusId)?.name ??
        `status ${statusId}`
      const type = types.find((t) => t.id === typeId)
      throw new InvalidInput(
        type !== undefined && !type.statuses.some((s) => s.id === statusId)
          ? `${key} is a ${type.name}, and Jira's workflow for ${type.name} has no ${name}`
          : `Jira's workflow does not let ${key} go to ${name} from where it is`,
      )
    }
    await jira('POST', `/issue/${key}/transitions`, { transition: { id: transition.id } })
  }

  async function toComment(target: string, c: JiraComment, mediaMap: MediaMap): Promise<Comment> {
    const meta = c.properties?.find((p) => p.key === PROPERTY)?.value as
      | { author: CommentAuthor; kind: CommentKind; name?: string }
      | undefined
    const author = meta?.author ?? 'human'
    const kind = meta?.kind ?? 'note'
    let content = c.body.content
    const first = content[0]?.content?.map((n) => n.text ?? '').join('')
    if (meta && first === prefixOf(author, kind)) content = content.slice(1)
    return {
      id: c.id,
      target,
      author,
      ...authorNameOf(meta?.name, c.author?.displayName),
      kind,
      body: adfToMarkdown({ ...c.body, content }, mediaMap),
      createdAt: c.created,
    }
  }

  // One project property per assignee, so engines taking different people's items each keep
  // their own (D133).
  const heartbeatKey =
    options.assignee === undefined ? HEARTBEAT : `${HEARTBEAT}.${options.assignee}`

  // Puts the project's first board's columns in this order of status ids, then reads the board
  // back (D135). Only Jira's own internal API moves columns; it has answered 500 and saved
  // anyway, so the read back is what says whether it worked.
  async function orderBoard(order: string[]): Promise<boolean> {
    const board = (await projectBoards())[0]
    if (board === undefined) return false
    const shown = async () =>
      (
        await jira<{ columnConfig: { columns: { statuses: { id: string }[] }[] } }>(
          'GET',
          `/rest/agile/1.0/board/${board.id}/configuration`,
        )
      ).columnConfig.columns.flatMap((c) => c.statuses.map((st) => st.id))
    if (inOrder(await shown(), order)) return true
    try {
      type Column = {
        id: number
        name: string
        min: string
        max: string
        mappedStatuses: { id: string }[]
      }
      const model = await jira<{ rapidListConfig: { mappedColumns: Column[] } }>(
        'GET',
        `/rest/greenhopper/1.0/rapidviewconfig/editmodel.json?rapidViewId=${board.id}`,
      )
      const rank = (c: Column) => {
        const at = c.mappedStatuses.map((st) => order.indexOf(st.id)).filter((i) => i !== -1)
        return at.length === 0 ? order.length : Math.min(...at)
      }
      await jira('PUT', '/rest/greenhopper/1.0/rapidviewconfig/columns', {
        rapidViewId: board.id,
        currentStatisticsField: { id: 'none_' },
        showDaysInColumn: false,
        mappedColumns: [...model.rapidListConfig.mappedColumns]
          .sort((a, b) => rank(a) - rank(b))
          .map((c) => ({
            id: c.id,
            name: c.name,
            min: c.min,
            max: c.max,
            mappedStatuses: c.mappedStatuses.map((st) => ({ id: st.id })),
          })),
      }).catch(() => {})
    } catch {
      return false
    }
    return inOrder(await shown(), order)
  }

  // The project's statuses by issue type and every board's columns. listStatuses for each kind
  // and doctor all need them, and a start asks for them back to back: kept a few seconds so
  // that run reads them once, not so long that a column a person just moved in Jira is missed
  // on the next look. Pushing the stations changes both, so it drops what is kept.
  interface Layout {
    types: {
      id: string
      name: string
      // The name before the site's language translated it.
      statuses: { id: string; name: string; untranslatedName?: string }[]
    }[]
    boards: { name: string; columns: { name: string; statuses: { id: string }[] }[] }[]
  }
  // The project's boards, which the layout and the sprints both start from: one read a minute,
  // shared by whoever asks meanwhile, so a start reads them once.
  let boardsRead: { readAt: number; boards: Promise<{ id: number; name: string }[]> } | undefined
  function projectBoards(): Promise<{ id: number; name: string }[]> {
    const now = ctx.clock.now().getTime()
    if (boardsRead !== undefined && now - boardsRead.readAt < 60_000) return boardsRead.boards
    const read = jira<{ values: { id: number; name: string }[] }>(
      'GET',
      `/rest/agile/1.0/board?projectKeyOrId=${options.project}`,
    ).then((r) => r.values)
    boardsRead = { readAt: now, boards: read }
    read.catch(() => {
      if (boardsRead?.boards === read) boardsRead = undefined
    })
    return read
  }
  // Also asked for by each item read when types may differ (D225): those take one read some
  // minutes old, since a workflow rarely changes.
  let typesRead: { readAt: number; types: Promise<Layout['types']> } | undefined
  function projectTypes(maxAge: number): Promise<Layout['types']> {
    const now = ctx.clock.now().getTime()
    if (typesRead !== undefined && now - typesRead.readAt < maxAge) return typesRead.types
    const read = jira<Layout['types']>('GET', `/project/${options.project}/statuses`)
    typesRead = { readAt: now, types: read }
    read.catch(() => {
      if (typesRead?.types === read) typesRead = undefined
    })
    return read
  }
  // The flow's statuses an item of this type can never be in, while another type can.
  async function lacksOf(typeId: string): Promise<string[]> {
    if (options.issueTypes.items.length < 2) return []
    const types = await projectTypes(300_000)
    const own = types.find((t) => t.id === typeId)?.statuses
    if (own === undefined) return []
    const anywhere = types.filter((t) => options.issueTypes.items.includes(t.id))
    return ctx.statuses.mapped('item').filter((s) => {
      const key = ctx.statuses.toTracker('item', s)
      return (
        !own.some((st) => st.id === key) &&
        anywhere.some((t) => t.statuses.some((st) => st.id === key))
      )
    })
  }
  // Columns and estimation, read once for both: a start asks for the columns, and the items
  // listed right after need the field they are estimated in (D236).
  interface BoardConfiguration {
    columnConfig: { columns: Layout['boards'][number]['columns'] }
    estimation?: { type?: string; field?: { fieldId?: string } } | null
  }
  const configurations = new Map<number, { readAt: number; read: Promise<BoardConfiguration> }>()
  function boardConfiguration(board: number, maxAge: number): Promise<BoardConfiguration> {
    const now = ctx.clock.now().getTime()
    const kept = configurations.get(board)
    if (kept !== undefined && now - kept.readAt < maxAge) return kept.read
    const read = jira<BoardConfiguration>('GET', `/rest/agile/1.0/board/${board}/configuration`)
    configurations.set(board, { readAt: now, read })
    read.catch(() => {
      if (configurations.get(board)?.read === read) configurations.delete(board)
    })
    return read
  }
  // The number field the project's first board estimates in, as each board picks its own: none
  // where estimation is off, or counts issues or hours. An estimate is not worth failing a read
  // over, so a board that does not answer has none.
  async function estimateField(): Promise<string | undefined> {
    try {
      const board = (await projectBoards())[0]?.id
      if (board === undefined) return undefined
      const { estimation } = await boardConfiguration(board, 60_000)
      const id = estimation?.type === 'field' ? estimation.field?.fieldId : undefined
      return id?.startsWith('customfield_') === true ? id : undefined
    } catch {
      return undefined
    }
  }
  let layoutRead: { readAt: number; layout: Promise<Layout> } | undefined
  function layout(): Promise<Layout> {
    const now = ctx.clock.now().getTime()
    if (layoutRead !== undefined && now - layoutRead.readAt < 10_000) return layoutRead.layout
    const read = (async (): Promise<Layout> => {
      const [types, values] = await Promise.all([projectTypes(10_000), projectBoards()])
      const boards = await Promise.all(
        values.map(async (board) => ({
          name: board.name,
          columns: (await boardConfiguration(board.id, 10_000)).columnConfig.columns,
        })),
      )
      return { types, boards }
    })()
    layoutRead = { readAt: now, layout: read }
    read.catch(() => {
      if (layoutRead?.layout === read) layoutRead = undefined
    })
    return read
  }

  // The items souzu sees are the ones the project's first board shows (D140): on a board with
  // sprints, those of the sprints under way; on one without, all of them. A sprint starts or
  // ends rarely, so the board's sprints not closed are kept a minute rather than asked for on
  // every list; souzu's own sprint changes drop what is kept (D201).
  interface JiraSprint {
    id: number
    name: string
    state: 'future' | 'active' | 'closed'
    goal?: string
    startDate?: string
    endDate?: string
    completeDate?: string
  }
  // backlog: a board without sprints whose backlog is turned on, a kanban board's (D203).
  type SprintState = { board?: number; open?: JiraSprint[]; backlog?: boolean }
  // Kept as the read under way, so callers meanwhile share it rather than each asking.
  let sprintRead: { readAt: number; read: Promise<SprintState> } | undefined
  function boardSprints(): Promise<SprintState> {
    const now = ctx.clock.now().getTime()
    if (sprintRead !== undefined && now - sprintRead.readAt < 60_000) return sprintRead.read
    const read = readBoardSprints()
    sprintRead = { readAt: now, read }
    read.catch(() => {
      if (sprintRead?.read === read) sprintRead = undefined
    })
    return read
  }
  async function readBoardSprints(): Promise<SprintState> {
    const board = (await projectBoards())[0]?.id
    let open: JiraSprint[] | undefined
    if (board !== undefined)
      try {
        open = []
        for (let startAt = 0; ;) {
          const page = await jira<{ values: JiraSprint[]; isLast?: boolean }>(
            'GET',
            `/rest/agile/1.0/board/${board}/sprint?state=active,future&startAt=${startAt}`,
          )
          open.push(...page.values)
          startAt += page.values.length
          if (page.isLast !== false || page.values.length === 0) break
        }
      } catch (e) {
        // Jira's way of saying the board has no sprints. Anything else is not an answer:
        // taking it as "all items" would let the engine at the backlog.
        if (!(e instanceof JiraHttpError && e.status === 400)) throw e
        open = undefined
      }
    // Without sprints, a kanban board may still keep a backlog, which Jira turns on per board.
    let backlog = false
    if (board !== undefined && open === undefined) {
      const { features } = await jira<{ features?: { feature: string; state: string }[] }>(
        'GET',
        `/rest/agile/1.0/board/${board}/features`,
      )
      backlog = (features ?? []).some(
        (f) => f.feature === 'jsw.agility.backlog' && f.state === 'ENABLED',
      )
    }
    return {
      ...(board === undefined ? {} : { board }),
      ...(open === undefined ? {} : { open }),
      ...(backlog ? { backlog } : {}),
    }
  }
  // The keys in a kanban board's backlog. Status does not tell them from the board's, and JQL
  // cannot ask, so they are read from the board each time (D203).
  async function kanbanBacklog(): Promise<{ board: number; keys: Set<string> } | undefined> {
    const read = await boardSprints()
    if (read.backlog !== true || read.board === undefined) return undefined
    const keys = new Set<string>()
    for (let startAt = 0; ;) {
      const page = await jira<{ issues: { key: string }[]; total?: number }>(
        'GET',
        `/rest/agile/1.0/board/${read.board}/backlog?fields=key&maxResults=100&startAt=${startAt}`,
      )
      for (const i of page.issues) keys.add(i.key)
      startAt += page.issues.length
      if (page.issues.length === 0 || startAt >= (page.total ?? 0)) break
    }
    return { board: read.board, keys }
  }
  // As Jira names them, counting the closed ones too.
  async function nextSprintName(): Promise<string> {
    const { board } = await boardSprints()
    if (board === undefined) throw new InvalidInput(`project ${options.project} has no board`)
    const { total } = await jira<{ total?: number }>(
      'GET',
      `/rest/agile/1.0/board/${board}/sprint?maxResults=1`,
    )
    return `${options.project} Sprint ${(total ?? 0) + 1}`
  }
  const BOARD: Sprint = { id: BOARD_SPRINT, name: 'Board', goal: '', state: 'active', board: true }
  async function activeSprints(): Promise<number[] | undefined> {
    return (await boardSprints()).open?.filter((s) => s.state === 'active').map((s) => s.id)
  }
  const toSprint = (s: JiraSprint): Sprint => ({
    id: String(s.id),
    name: s.name,
    goal: s.goal ?? '',
    state: s.state,
    ...(s.startDate === undefined ? {} : { startDate: s.startDate }),
    ...(s.endDate === undefined ? {} : { endDate: s.endDate }),
    ...(s.completeDate === undefined ? {} : { completedAt: s.completeDate }),
  })
  // A sprint as it is now, refused when unknown or closed.
  async function openSprint(id: string): Promise<JiraSprint> {
    let sprint: JiraSprint
    try {
      sprint = await jira<JiraSprint>('GET', `/rest/agile/1.0/sprint/${Number(id)}`)
    } catch (e) {
      if (e instanceof JiraHttpError && e.status === 404)
        throw new NotFound(`there is no sprint ${id} to plan in`)
      throw e
    }
    if (sprint.state === 'closed') throw new NotFound(`there is no sprint ${id} to plan in`)
    return sprint
  }
  async function archiveCall(path: string, refs: readonly string[]): Promise<void> {
    for (let i = 0; i < refs.length; i += 1000) {
      const { errors } = await jira<{ errors?: Record<string, { message?: string }> }>(
        'PUT',
        path,
        { issueIdsOrKeys: refs.slice(i, i + 1000) },
      )
      const failed = Object.values(errors ?? {}).flatMap((e) => e.message ?? [])
      if (failed.length > 0) throw new InvalidInput(failed.join('; '))
    }
  }
  // Only the fields given: a PUT would clear the rest (D201).
  async function writeSprint(id: string, body: Record<string, unknown>): Promise<Sprint> {
    const saved = await jira<JiraSprint>('POST', `/rest/agile/1.0/sprint/${Number(id)}`, body)
    sprintRead = undefined
    return toSprint(saved)
  }
  const sprintDates = (patch: SprintPatch): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const [key, name] of [
      ['startDate', 'the start'],
      ['endDate', 'the end'],
    ] as const) {
      const value = patch[key]
      if (value === undefined) continue
      const at = Date.parse(value)
      if (Number.isNaN(at)) throw new InvalidInput(`${name} is not a date: ${value}`)
      out[key] = new Date(at).toISOString()
    }
    return out
  }
  // undefined when no sprint is under way on a board that has them: it shows no items then.
  async function itemScope(): Promise<string | undefined> {
    const ids = await activeSprints()
    if (ids === undefined) return ''
    return ids.length === 0 ? undefined : ` AND sprint in (${ids.join(', ')})`
  }

  return {
    ...(options.assignee === undefined ? {} : { assignee: options.assignee }),

    async list(kind, statuses) {
      // `status in ()` is not valid JQL.
      if (statuses.length === 0) return []
      const keys = statuses.map((s) => ctx.statuses.toTracker(kind, s))
      // Tasks follow their item, which is what the scope is about.
      const scope = kind === 'item' ? await itemScope() : ''
      if (scope === undefined) return []
      const [issues, kanban] = await Promise.all([
        search(
          `project = "${options.project}" AND ${typeIn(kind)} AND status in (${keys.join(', ')})${scope} ORDER BY Rank ASC`,
        ),
        kanbanBacklog(),
      ])
      const units = await Promise.all(issues.map(toWorkUnit))
      if (kanban === undefined) return units
      return units.filter((u) => !kanban.keys.has(kind === 'item' ? u.ref : (u.parent ?? '')))
    },

    async children(item) {
      return Promise.all((await childIssues(item)).map(toWorkUnit))
    },

    async dependencies(item) {
      const issues = await childIssues(item)
      const siblings = new Set(issues.map((i) => i.key))
      return issues.flatMap((issue): Dependency[] =>
        (issue.fields.issuelinks ?? [])
          .filter((l) => l.type.id === options.dependencyLinkType)
          .flatMap((l) =>
            l.inwardIssue && siblings.has(l.inwardIssue.key)
              ? [{ task: issue.key, blockedBy: l.inwardIssue.key }]
              : [],
          ),
      )
    },

    // Three kinds of call, none atomic together (D47): if a link fails the task exists
    // without it, and the error says so.
    async createTask(item, task) {
      const parent = await getItem(item)
      const siblings = new Set((parent.fields.subtasks ?? []).map((t) => t.key))
      const foreign = task.blockedBy.filter((ref) => !siblings.has(ref))
      if (foreign.length > 0)
        throw new InvalidInput(`${foreign.join(', ')} is not a task of ${item}`)
      const statusId = ctx.statuses.toTracker('task', task.status)
      const fields: Record<string, unknown> = {
        project: { key: options.project },
        issuetype: { id: options.issueTypes.task },
        parent: { key: item },
        summary: task.title,
      }
      if (task.body !== '')
        fields['description'] = await markdownToAdf(task.body, (id) =>
          Promise.reject(new InvalidInput(`a new task has no attachment ${id} yet`)),
        )
      const { key } = await jira<{ key: string }>('POST', '/issue', {
        fields,
        properties: [{ key: PROPERTY, value: { origin: task.origin } }],
      })
      if ((await getIssue(key)).fields.status.id !== statusId) await moveTo(key, statusId)
      for (const blocker of task.blockedBy)
        await jira('POST', '/issueLink', {
          type: { id: options.dependencyLinkType },
          inwardIssue: { key: blocker },
          outwardIssue: { key },
        })
      return toWorkUnit(await getIssue(key))
    },

    async createItem(item) {
      const statusId = ctx.statuses.toTracker('item', item.status)
      const fields: Record<string, unknown> = {
        project: { key: options.project },
        issuetype: { id: options.issueTypes.items[0] },
        summary: item.title,
      }
      // A new issue has no attachments yet, so its body cannot embed one.
      if (item.body !== '')
        fields['description'] = await markdownToAdf(item.body, (id) =>
          Promise.reject(new InvalidInput(`a new item has no attachment ${id} yet`)),
        )
      const { key } = await jira<{ key: string }>('POST', '/issue', { fields })
      // New issues land in the workflow's initial status. Two calls, not atomic (D47):
      // if the move fails the issue stays where Jira put it, and the error says so.
      let issue = await getIssue(key)
      if (issue.fields.status.id !== statusId) {
        await moveTo(key, statusId)
        issue = await getIssue(key)
      }
      // Into the sprint under way, or onto a kanban board, or it lands in the backlog, off the
      // board it was made on. One made for the backlog is there already.
      if (item.backlog === true) return toWorkUnit(issue)
      const sprint = (await activeSprints())?.[0]
      if (sprint !== undefined)
        await jira('POST', `/rest/agile/1.0/sprint/${sprint}/issue`, { issues: [key] })
      const { board, backlog } = await boardSprints()
      if (backlog === true && board !== undefined)
        await jira('POST', `/rest/agile/1.0/board/${board}/issue`, { issues: [key] })
      return toWorkUnit(issue)
    },

    async get(ref) {
      return toWorkUnit(await getUnit(ref))
    },

    // The agile view of the issue names the sprint it is in now; a search would lag behind an
    // item made a moment ago (D54).
    async inScope(item) {
      const kanban = await kanbanBacklog()
      if (kanban !== undefined) return !kanban.keys.has(item)
      const ids = await activeSprints()
      if (ids === undefined || ids.length === 0) return true
      const { fields } = await jira<{ fields: { sprint?: { id: number } | null } }>(
        'GET',
        `/rest/agile/1.0/issue/${item}?fields=sprint`,
      )
      return fields.sprint != null && ids.includes(fields.sprint.id)
    },

    // Sprints (D201) on the project's first board, the one souzu reads.
    // A kanban board with a backlog shows as the board alone, as a local one without sprints.
    async sprints() {
      const read = await boardSprints()
      return read.backlog === true ? [BOARD] : read.open?.map(toSprint)
    },

    // The board's backlog feature turned on (D214). The items stay on the board; turning
    // sprints on instead would send every one of them to the backlog. Takes a project admin.
    async enableBacklog() {
      const { board } = await boardSprints()
      if (board === undefined) throw new InvalidInput(`project ${options.project} has no board`)
      try {
        await jira('PUT', `/rest/agile/1.0/board/${board}/features`, {
          boardId: board,
          feature: 'jsw.agility.backlog',
          enabling: true,
        })
      } catch (e) {
        if (e instanceof JiraHttpError && (e.status === 401 || e.status === 403))
          throw new Forbidden(
            `Jira refused to turn the backlog on for ${options.project}: it takes a project admin, who can turn it on under the board's Features`,
          )
        throw e
      }
      // Read again: the board now keeps a backlog.
      sprintRead = undefined
    },

    // A search per sprint and one for the backlog, each in Jira's Rank: naming each issue's
    // sprint would need its custom field. An issue carried over from a closed sprint holds both,
    // and JQL's not in matches a field with any value outside the set, so the backlog search
    // finds it too: what a sprint holds is taken out of it here (D201).
    async plan(done): Promise<SprintGroup[]> {
      const base = `project = "${options.project}" AND ${typeIn('item')}`
      const kanban = await kanbanBacklog()
      if (kanban !== undefined) {
        const items = await Promise.all((await search(`${base} ORDER BY Rank ASC`)).map(toWorkUnit))
        return [
          { sprint: BOARD_SPRINT, items: items.filter((i) => !kanban.keys.has(i.ref)) },
          { items: items.filter((i) => kanban.keys.has(i.ref) && i.status !== done) },
        ]
      }
      const open = (await boardSprints()).open ?? []
      const notDone =
        done !== undefined && ctx.statuses.mapped('item').includes(done)
          ? ` AND status != ${ctx.statuses.toTracker('item', done)}`
          : ''
      const read = async (jql: string) =>
        Promise.all((await search(`${base} AND ${jql} ORDER BY Rank ASC`)).map(toWorkUnit))
      const [groups, backlog] = await Promise.all([
        Promise.all(
          open.map(async (s) => ({ sprint: String(s.id), items: await read(`sprint = ${s.id}`) })),
        ),
        read(`(sprint is EMPTY OR sprint not in openSprints())${notDone}`),
      ])
      const planned = new Set(groups.flatMap((g) => g.items.map((i) => i.ref)))
      return [...groups, { items: backlog.filter((i) => !planned.has(i.ref)) }]
    },

    nextSprintName,

    async createSprint(patch) {
      const { board } = await boardSprints()
      if (board === undefined) throw new InvalidInput(`project ${options.project} has no board`)
      let name = patch.name?.trim() ?? ''
      if (name === '') name = await nextSprintName()
      const made = await jira<JiraSprint>('POST', '/rest/agile/1.0/sprint', {
        name,
        originBoardId: board,
        ...(patch.goal === undefined ? {} : { goal: patch.goal }),
        ...sprintDates(patch),
      })
      sprintRead = undefined
      return toSprint(made)
    },

    async updateSprint(id, patch) {
      await openSprint(id)
      const name = patch.name?.trim()
      return writeSprint(id, {
        ...(name === undefined || name === '' ? {} : { name }),
        ...(patch.goal === undefined ? {} : { goal: patch.goal }),
        ...sprintDates(patch),
      })
    },

    async startSprint(id) {
      const sprint = await openSprint(id)
      if (sprint.state !== 'future') throw new InvalidInput(`${sprint.name} has already started`)
      if (sprint.startDate === undefined || sprint.endDate === undefined)
        throw new InvalidInput(`${sprint.name} needs a start and an end`)
      return writeSprint(id, {
        state: 'active',
        startDate: sprint.startDate,
        endDate: sprint.endDate,
      })
    },

    async completeSprint(id) {
      const sprint = await openSprint(id)
      if (sprint.state !== 'active') throw new InvalidInput(`${sprint.name} is not under way`)
      await writeSprint(id, { state: 'closed' })
    },

    // Jira's own archive (D203): archived issues leave every search and board, and reading one
    // still finds it. It answers 200 with what it could not archive in errors.
    async archive(refs) {
      await archiveCall('/issue/archive', refs)
    },
    async restore(refs) {
      await archiveCall('/issue/unarchive', refs)
    },

    // Asked for only when someone looks back, so not kept like the open ones (D203).
    async closedSprints() {
      const { board, open } = await boardSprints()
      if (board === undefined || open === undefined) return []
      const closed: JiraSprint[] = []
      for (let startAt = 0; ;) {
        const page = await jira<{ values: JiraSprint[]; isLast?: boolean }>(
          'GET',
          `/rest/agile/1.0/board/${board}/sprint?state=closed&startAt=${startAt}`,
        )
        closed.push(...page.values)
        startAt += page.values.length
        if (page.isLast !== false || page.values.length === 0) break
      }
      return closed
        .map(toSprint)
        .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    },

    async sprintItems(id) {
      const sprint = Number(id)
      if (!Number.isInteger(sprint)) throw new NotFound(`there is no sprint ${id}`)
      try {
        const issues = await search(
          `project = "${options.project}" AND ${typeIn('item')} AND sprint = ${sprint} ORDER BY Rank ASC`,
        )
        return Promise.all(issues.map(toWorkUnit))
      } catch (e) {
        // JQL answers a sprint it does not know with a 400.
        if (e instanceof JiraHttpError && e.status === 400)
          throw new NotFound(`there is no sprint ${id}`)
        throw e
      }
    },

    // From the history of the Sprint field, which also names the closed sprints an issue was in.
    // An issue made straight into a sprint has no entry for it: it was there since it was made.
    // A search by sprint misses the ones that left it before it closed, which is every one souzu
    // carries over, so whatever changed since the first sprint is looked through. A day earlier:
    // JQL takes the date in the time zone of the token's owner.
    async sprintMoves(ids, since) {
      const sprints = ids.map(Number).filter((n) => Number.isInteger(n))
      const field = (await fields()).find(
        (f) => f.schema?.custom === 'com.pyxis.greenhopper.jira:gh-sprint',
      )?.id
      if (sprints.length === 0 || field === undefined) return {}
      const from = new Date(Date.parse(since) - 86_400_000).toISOString().slice(0, 10)
      type Held = { id: string; key: string; fields: Record<string, unknown> & { created: string } }
      const issues: Held[] = []
      let nextPageToken: string | undefined
      do {
        const page = await jira<{ issues: Held[]; nextPageToken?: string }>('POST', '/search/jql', {
          jql: `project = "${options.project}" AND ${typeIn('item')} AND (sprint in (${sprints.join(', ')}) OR updated >= "${from}")`,
          fields: ['created', field],
          maxResults: 100,
          ...(nextPageToken === undefined ? {} : { nextPageToken }),
        })
        issues.push(...page.issues)
        nextPageToken = page.nextPageToken
      } while (nextPageToken !== undefined)
      type Change = { created: number; items: { from?: string | null; to?: string | null }[] }
      const changes = new Map<string, Change[]>()
      for (let i = 0; i < issues.length; i += 1000) {
        let pageToken: string | undefined
        do {
          const page = await jira<{
            issueChangeLogs: { issueId: string; changeHistories: Change[] }[]
            nextPageToken?: string
          }>('POST', '/changelog/bulkfetch', {
            issueIdsOrKeys: issues.slice(i, i + 1000).map((x) => x.key),
            fieldIds: [field],
            maxResults: 1000,
            ...(pageToken === undefined ? {} : { nextPageToken: pageToken }),
          })
          for (const log of page.issueChangeLogs)
            changes.set(String(log.issueId), [
              ...(changes.get(String(log.issueId)) ?? []),
              ...log.changeHistories,
            ])
          pageToken = page.nextPageToken
        } while (pageToken !== undefined)
      }
      // "35, 36": every sprint the field held.
      const listed = (held: string | null | undefined): string[] =>
        (held ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s !== '')
      return Object.fromEntries(
        issues.flatMap((issue): [Ref, SprintMove[]][] => {
          const own = (changes.get(String(issue.id)) ?? [])
            .flatMap((c) => c.items.map((item) => ({ at: c.created, ...item })))
            .sort((a, b) => a.at - b.at)
          const now = (issue.fields[field] ?? []) as { id: number }[]
          const first = own[0] === undefined ? now.map((s) => String(s.id)) : listed(own[0].from)
          const moves = [
            ...(first.length === 0
              ? []
              : [{ at: new Date(issue.fields.created).toISOString(), sprints: first }]),
            ...own.map((c) => ({ at: new Date(c.at).toISOString(), sprints: listed(c.to) })),
          ]
          return moves.some((m) => m.sprints.some((s) => ids.includes(s)))
            ? [[issue.key, moves]]
            : []
        }),
      )
    },

    // In one search however many the epics; one Jira does not know finds nothing. Refs go into
    // the JQL, so only what reads as a key.
    async itemsUnder(epics, statuses) {
      const keys = epics.filter((e) => /^[A-Z][A-Z0-9_]*-\d+$/.test(e))
      if (keys.length === 0 || statuses.length === 0) return []
      const held = statuses.map((s) => ctx.statuses.toTracker('item', s))
      const issues = await search(
        `project = "${options.project}" AND ${typeIn('item')} AND parent in (${keys.join(', ')}) AND status in (${held.join(', ')}) ORDER BY Rank ASC`,
      )
      return Promise.all(issues.map(toWorkUnit))
    },

    // Jira takes 50 issues a call.
    async moveToSprint(refs, sprint) {
      const { board, backlog } = await boardSprints()
      if (backlog === true && board !== undefined) {
        if (sprint !== undefined && sprint !== BOARD_SPRINT)
          throw new NotFound(`there is no sprint ${sprint} to plan in`)
        // The backlog call without the board says 204 and moves nothing on a kanban board.
        for (let i = 0; i < refs.length; i += 50)
          await jira(
            'POST',
            sprint === undefined
              ? `/rest/agile/1.0/backlog/${board}/issue`
              : `/rest/agile/1.0/board/${board}/issue`,
            { issues: refs.slice(i, i + 50) },
          )
        return
      }
      if (sprint !== undefined) await openSprint(sprint)
      for (let i = 0; i < refs.length; i += 50) {
        const issues = refs.slice(i, i + 50)
        if (sprint === undefined) await jira('POST', '/rest/agile/1.0/backlog/issue', { issues })
        else await jira('POST', `/rest/agile/1.0/sprint/${Number(sprint)}/issue`, { issues })
      }
    },

    // Jira has no conditional transition, so this re-reads right before moving and accepts
    // the small window between the two calls (stop-and-recovery.md).
    async transition(ref, expectedFrom, to) {
      const issue = await getUnit(ref)
      const kind = kindOf(issue) ?? 'item'
      // An item in a status no station is keyed to moves from Jira's own key (D134).
      const from = ctx.statuses.mapped(kind).includes(expectedFrom)
        ? ctx.statuses.toTracker(kind, expectedFrom)
        : expectedFrom
      if (issue.fields.status.id !== from)
        throw new StatusConflict(expectedFrom, await toWorkUnit(issue))
      await moveTo(ref, ctx.statuses.toTracker(kind, to), issue.fields.issuetype.id)
      return toWorkUnit(await getIssue(ref))
    },

    // Same re-read before writing as transition.
    async updateItem(ref, expectedVersion, patch) {
      const issue = await getUnit(ref)
      if (versionOf(issue, paragraphs) !== expectedVersion)
        throw new EditConflict(await toWorkUnit(issue))
      const fields: Record<string, unknown> = {}
      if (patch.title !== undefined) fields['summary'] = patch.title
      if (patch.body !== undefined)
        fields['description'] =
          patch.body === '' ? null : await markdownToAdf(patch.body, mediaResolver(issue))
      const sections = Object.entries(patch.sections ?? {})
      for (const [id, text] of sections) {
        if (!paragraphs.includes(id) || (issue as WithParagraphs).fields[id] === undefined)
          throw new InvalidInput(`${ref} has no text field ${id}`)
        fields[id] = text.trim() === '' ? null : await markdownToAdf(text, mediaResolver(issue))
      }
      try {
        await jira('PUT', `/issue/${ref}`, { fields })
      } catch (e) {
        if (sections.length === 0 || !(e instanceof JiraHttpError) || e.status !== 400) throw e
        const ids = sections.map(([id]) => id)
        // Refused for something else, e.g. a title too long: Jira's own words say it best.
        if (!ids.some((id) => e.message.includes(id))) throw e
        throw new InvalidInput(
          `Jira did not take the edit: ${await offScreen(ids, e.message)} has to be on the screen of ${ref}'s issue type`,
        )
      }
      return toWorkUnit(await getIssue(ref))
    },

    // Jira's own Rank, the order its boards show (D115). It answers 207 when an issue could not
    // be ranked, so the entries are read for errors.
    async rank(ref, place) {
      const anchor = 'before' in place ? place.before : place.after
      await getItem(ref)
      await getItem(anchor)
      if (ref === anchor) return
      const result = await jira<{ entries?: { issueKey: string; errors?: string[] }[] }>(
        'PUT',
        '/rest/agile/1.0/issue/rank',
        'before' in place
          ? { issues: [ref], rankBeforeIssue: anchor }
          : { issues: [ref], rankAfterIssue: anchor },
      )
      const failed = result?.entries?.find((e) => (e.errors ?? []).length > 0)
      if (failed !== undefined)
        throw new Error(`Jira could not rank ${ref}: ${(failed.errors ?? []).join('; ')}`)
    },

    // Jira takes the issue's links, comments and attachments with it.
    async deleteTask(ref) {
      if (kindOf(await getUnit(ref)) !== 'task') throw new NotFound(`${ref} is not a task`)
      await jira('DELETE', `/issue/${ref}`)
    },

    // Its sub-tasks go with it, and Jira takes their links, comments and attachments along.
    async deleteItem(ref) {
      if (kindOf(await getUnit(ref)) !== 'item') throw new NotFound(`${ref} is not an item`)
      await jira('DELETE', `/issue/${ref}?deleteSubtasks=true`)
    },

    // update.labels adds or removes the one label, unlike fields.labels, which replaces all.
    async addLabel(ref, label) {
      await getUnit(ref)
      await jira('PUT', `/issue/${ref}`, { update: { labels: [{ add: label }] } })
      return toWorkUnit(await getIssue(ref))
    },
    async removeLabel(ref, label) {
      await getUnit(ref)
      await jira('PUT', `/issue/${ref}`, { update: { labels: [{ remove: label }] } })
      return toWorkUnit(await getIssue(ref))
    },

    async comments(target) {
      await getUnit(target)
      const fetchAll = async (expand: string): Promise<JiraComment[]> => {
        const all: JiraComment[] = []
        let total = 0
        do {
          const page = await jira<{ comments: JiraComment[]; total: number }>(
            'GET',
            `/issue/${target}/comment?orderBy=created&expand=${expand}&startAt=${all.length}&maxResults=100`,
          )
          all.push(...page.comments)
          total = page.total
          if (page.comments.length === 0) break
        } while (all.length < total)
        return all
      }
      let comments = await fetchAll('properties')
      let mediaMap: MediaMap = new Map()
      if (comments.some((c) => mediaIds(c.body).length > 0)) {
        comments = await fetchAll('properties,renderedBody')
        const issue = await getIssue(target)
        mediaMap = mediaMapFrom(
          comments.map((c) => c.renderedBody ?? '').join('\n'),
          issue.fields.attachment,
          comments.map((c) => c.body),
        )
      }
      return Promise.all(comments.map((c) => toComment(target, c, mediaMap)))
    },

    async addComment(comment) {
      const issue = await getUnit(comment.target)
      const body = await markdownToAdf(comment.body, mediaResolver(issue))
      const human = comment.author === 'human'
      // A person's own note written before sign-in existed is the only comment without the
      // property: one written straight in Jira has none either. A person's system line (D74)
      // carries it, with no visible prefix. Every comment souzu writes shows the engine's
      // Jira account, so the signed-in person's name rides in the property (D89).
      const tagged = !human || comment.kind !== 'note' || comment.authorName !== undefined
      if (!human)
        body.content.unshift({
          type: 'paragraph',
          content: [
            { type: 'text', text: prefixOf(comment.author, comment.kind), marks: [{ type: 'em' }] },
          ],
        })
      const created = await jira<JiraComment>('POST', `/issue/${comment.target}/comment`, {
        body,
        ...(!tagged
          ? {}
          : {
              properties: [
                {
                  key: PROPERTY,
                  value: {
                    author: comment.author,
                    kind: comment.kind,
                    ...(comment.authorName === undefined ? {} : { name: comment.authorName }),
                  },
                },
              ],
            }),
      })
      return {
        id: created.id,
        target: comment.target,
        author: comment.author,
        ...authorNameOf(comment.authorName, created.author?.displayName),
        kind: comment.kind,
        body: comment.body,
        createdAt: created.created,
      }
    },

    async attachments(target) {
      const issue = await getUnit(target)
      return issue.fields.attachment.map((a) => toAttachment(target, a))
    },

    async addAttachment(target, attachment) {
      await getUnit(target)
      const form = new FormData()
      form.append(
        'file',
        new Blob([attachment.data as Uint8Array<ArrayBuffer>], { type: attachment.mimeType }),
        attachment.filename,
      )
      const res = await jiraFetch(`/issue/${target}/attachments`, {
        method: 'POST',
        // Jira refuses uploads without this, as CSRF protection.
        headers: { 'X-Atlassian-Token': 'no-check' },
        body: form,
      })
      const [created] = (await res.json()) as JiraAttachment[]
      if (created === undefined) throw new Error(`Jira returned no attachment for ${target}`)
      return toAttachment(target, created)
    },

    async readAttachment(target, id) {
      const issue = await getUnit(target)
      const found = issue.fields.attachment.find((a) => String(a.id) === id)
      if (found === undefined) throw new NotFound(`${target} has no attachment ${id}`)
      // Someone may have put a far bigger file on the issue in Jira; the engine would hold
      // all of it in memory to pass it on.
      if (found.size > MAX_ATTACHMENT_BYTES)
        throw new InvalidInput(`${found.filename} is larger than 10 MB; open it in Jira`)
      // The download redirects to Atlassian's media service with a token in the URL.
      const res = await jiraFetch(`/attachment/content/${id}`, { headers: { Accept: '*/*' } })
      return {
        attachment: toAttachment(target, found),
        data: new Uint8Array(await res.arrayBuffer()),
      }
    },

    // Only the status changes, newest first, in one call however long the issue's history.
    async lastStatusChange(ref) {
      const { issueChangeLogs } = await jira<{
        issueChangeLogs: { changeHistories: { created: number }[] }[]
      }>('POST', '/changelog/bulkfetch', {
        issueIdsOrKeys: [ref],
        fieldIds: ['status'],
        maxResults: 1000,
      })
      const times = (issueChangeLogs[0]?.changeHistories ?? []).map((h) => h.created)
      return times.length === 0 ? undefined : new Date(Math.max(...times)).toISOString()
    },

    async listStatuses(kind) {
      // Per issue type, as the project's workflow gives them, in the order the project's first
      // board shows them; one on no column comes last (D134).
      const { types, boards } = await layout()
      const columns = boards[0]?.columns ?? []
      const order = columns.flatMap((c) => c.statuses.map((s) => s.id))
      const columnOf = new Map(columns.flatMap((c) => c.statuses.map((s) => [s.id, c.name])))
      const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length)
      // Every status any of the kind's types has; one some lack says which (D225).
      const own = typesOf(kind).flatMap((id) => types.find((t) => t.id === id) ?? [])
      const all = new Map(own.flatMap((t) => t.statuses).map((s) => [s.id, s]))
      return [...all.values()]
        .map((s) => {
          const column = columnOf.get(s.id)
          const missingOn = own
            .filter((t) => !t.statuses.some((o) => o.id === s.id))
            .map((t) => t.name)
          const { untranslatedName } = s
          return {
            key: s.id,
            name: s.name,
            ...(column === undefined ? {} : { column }),
            ...(untranslatedName === undefined || untranslatedName === s.name
              ? {}
              : { aliases: [untranslatedName] }),
            ...(missingOn.length === 0 ? {} : { missingOn }),
          }
        })
        .sort((a, b) => rank(a.key) - rank(b.key))
    },

    async pushStatuses(stations, preview) {
      const project = await jira<{ id: string; style?: string; issueTypes: { id: string }[] }>(
        'GET',
        `/project/${options.project}`,
      )
      // A company-managed workflow is shared across projects and only a Jira admin edits it.
      if (project.style !== 'next-gen')
        throw new InvalidInput(
          `${options.project} is a company-managed project: ask a Jira admin to change its workflow`,
        )
      type Status = {
        id: string
        name: string
        statusCategory: string
        statusReference: string
        description?: string
      }
      const read = () =>
        jira<{
          statuses: Status[]
          workflows: (JiraWorkflow & {
            id: string
            version: unknown
            statuses: unknown[]
            transitions: { id: string }[]
          })[]
        }>('POST', '/workflows?expand=values.transitions', {
          projectAndIssueTypes: options.issueTypes.items.map((issueTypeId) => ({
            projectId: project.id,
            issueTypeId,
          })),
        })
      const current = await read()
      const workflow = current.workflows[0]
      if (workflow === undefined) throw new InvalidInput(`no workflow for ${options.project}`)
      // Jira answers each workflow once, however many of the types share it.
      if (current.workflows.length > 1)
        throw new InvalidInput(
          `the issue types for items use ${current.workflows.length} workflows in ${options.project}: give them one, or pick the types that share one`,
        )
      const held = new Set(
        workflow.statuses.map((st) => (st as { statusReference: string }).statusReference),
      )
      const byName = new Map(current.statuses.map((st) => [st.name.toLowerCase(), st.id]))
      // A station without a status of its own takes one of the same name before a new one.
      const keyOf = (st: (typeof stations)[number]) =>
        st.key !== undefined && held.has(st.key) ? st.key : byName.get(st.name.toLowerCase())
      // A station and a task status of the same name share one status, made once.
      const missing = [
        ...new Map(
          stations
            .filter((st) => keyOf(st) === undefined)
            .map((st) => [st.name.toLowerCase(), st] as const),
        ).values(),
      ]
      const used = new Set([
        ...stations.map(keyOf),
        ...ctx.statuses.mapped('task').map((t) => ctx.statuses.toTracker('task', t)),
      ])
      const left = current.statuses
        .filter((st) => held.has(st.id) && !used.has(st.id))
        .map((st) => ({ key: st.id, name: st.name }))
      const keyed = () =>
        stations.flatMap((st) => {
          const key = keyOf(st)
          return key === undefined ? [] : [{ kind: st.kind, id: st.id, key }]
        })
      if (preview) return { added: missing.map(({ name }) => ({ name })), keys: keyed(), left }

      if (missing.length > 0) {
        const refs = missing.map(() => randomUUID())
        const top = Math.max(
          0,
          ...workflow.transitions.map((t) => Number((t as { id?: string }).id) || 0),
        )
        const category = { todo: 'TODO', 'in-progress': 'IN_PROGRESS', done: 'DONE' } as const
        await jira('POST', '/workflows/update', {
          statuses: [
            ...current.statuses.map(
              ({ id, name, statusCategory, statusReference, description }) => ({
                id,
                name,
                statusCategory,
                statusReference,
                description: description ?? '',
              }),
            ),
            ...missing.map((st, i) => ({
              name: st.name,
              statusCategory: category[st.category],
              statusReference: refs[i],
              description: '',
            })),
          ],
          workflows: [
            {
              id: workflow.id,
              version: workflow.version,
              statuses: [
                ...workflow.statuses,
                ...refs.map((ref) => ({ statusReference: ref, properties: {}, layout: {} })),
              ],
              // From anywhere, as the project's own statuses are (D59).
              transitions: [
                ...workflow.transitions,
                ...missing.map((st, i) => ({
                  id: String(top + 10 * (i + 1)),
                  type: 'GLOBAL',
                  toStatusReference: refs[i],
                  links: [],
                  name: st.name,
                  actions: [],
                  validators: [],
                  triggers: [],
                  properties: {},
                })),
              ],
            },
          ],
        })
        const after = await read()
        for (const st of after.statuses) byName.set(st.name.toLowerCase(), st.id)
        for (const st of after.workflows[0]?.statuses ?? [])
          held.add((st as { statusReference: string }).statusReference)
      }
      const keys = keyed()
      // The board in the stations' order; task statuses sit wherever the board has them.
      const order = [...new Set(keys.filter((k) => k.kind === 'item').map((k) => k.key))]
      const ordered = await orderBoard(order)
      layoutRead = undefined
      typesRead = undefined
      configurations.clear()
      return {
        added: missing.map(({ name }) => {
          const key = byName.get(name.toLowerCase())
          return { name, ...(key === undefined ? {} : { key }) }
        }),
        keys,
        left,
        ordered,
      } satisfies StatusPush
    },

    async listUnkeyed() {
      const keys = ctx.statuses.mapped('item').map((s) => ctx.statuses.toTracker('item', s))
      const scope = await itemScope()
      if (scope === undefined) return []
      const issues = await search(
        `project = "${options.project}" AND ${typeIn('item')}${keys.length > 0 ? ` AND status not in (${keys.join(', ')})` : ''}${scope} ORDER BY Rank ASC`,
      )
      // Most boards have none, and the backlog is one more request on every round.
      if (issues.length === 0) return []
      const kanban = await kanbanBacklog()
      return Promise.all(issues.filter((i) => kanban?.keys.has(i.key) !== true).map(toWorkUnit))
    },

    async doctor(transitions) {
      const [project, { types, boards }, sprintRights] = await Promise.all([
        jira<{ id: string }>('GET', `/project/${options.project}`),
        layout(),
        jira<{ permissions: Record<string, { havePermission: boolean }> }>(
          'GET',
          `/mypermissions?projectKey=${options.project}&permissions=MANAGE_SPRINTS_PERMISSION`,
        ),
      ])
      const byKind = await Promise.all(
        KINDS.map(async (kind): Promise<DoctorFinding[]> => {
          const wanted = transitions.filter((t) => t.kind === kind)
          if (wanted.length === 0) return []
          const ids = typesOf(kind)
          const { workflows } = await jira<{ workflows: JiraWorkflow[] }>('POST', '/workflows', {
            projectAndIssueTypes: ids.map((issueTypeId) => ({
              projectId: project.id,
              issueTypeId,
            })),
          })
          if (workflows.length === 0)
            return [
              { level: 'error', message: `no workflow for ${kind} issue type ${ids.join(', ')}` },
            ]
          const mapped = ctx.statuses.mapped(kind)
          const found: DoctorFinding[] = []
          for (const workflow of workflows) {
            const held = new Set(workflow.statuses.map((s) => s.statusReference))
            for (const { from, to } of wanted) {
              // A status keyed to nothing in the workflow is reported once, by listStatuses.
              if (!mapped.includes(from) || !mapped.includes(to)) continue
              const keys = [
                ctx.statuses.toTracker(kind, from),
                ctx.statuses.toTracker(kind, to),
              ] as const
              if (!keys.every((k) => held.has(k))) continue
              if (!allowsMove(workflow, ...keys))
                found.push({
                  level: 'error',
                  message: `Jira does not let a ${kind} go from ${from} to ${to}, which a rule does: the agent's work would end with the card stuck. Add a transition from status ${keys[0]} to ${keys[1]} in the workflow "${workflow.name}"`,
                })
            }
          }
          return found
        }),
      )
      const findings = byKind.flat()
      // A type whose workflow lacks a status the rules move items into (D225).
      const used = new Set(
        transitions.filter((t) => t.kind === 'item').flatMap((t) => [t.from, t.to]),
      )
      for (const id of options.issueTypes.items) {
        const lacking = (await lacksOf(id)).filter((s) => used.has(s))
        if (lacking.length === 0) continue
        const type = types.find((t) => t.id === id)?.name ?? id
        findings.push({
          level: 'warning',
          message: `agents leave ${type} cards alone: Jira's workflow for ${type} has no ${lacking.join(', ')}, which a rule moves cards into. Add it there, or take ${type} off the issue types for items if agents never work on it`,
        })
      }
      // A status no board column shows is a card nobody sees on the Jira board (plan.md 14).
      // One the project lacks is listStatuses' to report, as above.
      const inProject = new Set(types.flatMap((t) => t.statuses.map((st) => st.id)))
      for (const board of boards) {
        const shown = new Set(board.columns.flatMap((c) => c.statuses.map((s) => s.id)))
        for (const kind of KINDS)
          for (const status of ctx.statuses.mapped(kind)) {
            const key = ctx.statuses.toTracker(kind, status)
            if (inProject.has(key) && !shown.has(key))
              findings.push({
                level: 'warning',
                message: `cards in ${kind} status ${status} do not show on the Jira board "${board.name}", though agents still work on them: no column there holds status ${key}. Add it to a column if people follow that board`,
              })
          }
      }
      // The board push orders is the first, the one souzu reads (D140). mapped() lists the
      // stations in their order; two sharing a status count once, where the first sits.
      const first = boards[0]
      const stations = ctx.statuses
        .mapped('item')
        .filter((s) => inProject.has(ctx.statuses.toTracker('item', s)))
      const order = [...new Set(stations.map((s) => ctx.statuses.toTracker('item', s)))]
      if (
        first !== undefined &&
        !inOrder(
          first.columns.flatMap((c) => c.statuses.map((s) => s.id)),
          order,
        )
      )
        findings.push({
          level: 'warning',
          message: `the Jira board "${first.name}" has its columns in another order than here (${stations.join(' › ')}): there they are ${first.columns.map((c) => c.name).join(' › ')}. Nothing stops working`,
          pushFixes: true,
        })
      // Cards still run without it; only starting and completing sprints in souzu fails (D201).
      // The board's sprints are asked for only then, off the way of a usual start.
      if (
        sprintRights.permissions['MANAGE_SPRINTS_PERMISSION']?.havePermission !== true &&
        (await boardSprints()).open !== undefined
      )
        findings.push({
          level: 'warning',
          message: `the Jira account cannot manage sprints in ${options.project}: sprints cannot be created, started or completed from souzu`,
        })
      return findings
    },

    async readHeartbeats() {
      const { keys } = await jira<{ keys: { key: string }[] }>(
        'GET',
        `/project/${options.project}/properties`,
      )
      const beats: Heartbeat[] = []
      for (const { key } of keys) {
        if (key !== HEARTBEAT && !key.startsWith(`${HEARTBEAT}.`)) continue
        try {
          const { value } = await jira<{ value: Heartbeat }>(
            'GET',
            `/project/${options.project}/properties/${key}`,
          )
          beats.push(value)
        } catch (e) {
          // Cleared between the two reads.
          if (!(e instanceof JiraHttpError && e.status === 404)) throw e
        }
      }
      return beats
    },

    async writeHeartbeat(beat) {
      const path = `/project/${options.project}/properties/${heartbeatKey}`
      if (beat !== undefined) return void (await jira('PUT', path, beat))
      try {
        await jira('DELETE', path)
      } catch (e) {
        if (!(e instanceof JiraHttpError && e.status === 404)) throw e
      }
    },

    keepsSections: true,

    async setDueDate(ref, day) {
      await getItem(ref)
      try {
        await jira('PUT', `/issue/${ref}`, { fields: { duedate: day ?? null } })
      } catch (e) {
        if (!(e instanceof JiraHttpError) || e.status !== 400) throw e
        throw new InvalidInput(
          `Jira did not take the date: ${await offScreen(['duedate'], e.message)} has to be on the screen of ${ref}'s issue type`,
        )
      }
      return toWorkUnit(await getIssue(ref))
    },

    async estimates() {
      return (await estimateField()) !== undefined
    },
    // Through the board, which writes its own field even when that is on no screen (D236).
    async setEstimate(ref, points) {
      await getItem(ref)
      const board = (await projectBoards())[0]?.id
      if (board === undefined) throw new InvalidInput(`project ${options.project} has no board`)
      await jira('PUT', `/rest/agile/1.0/issue/${ref}/estimation?boardId=${board}`, {
        value: points === undefined ? null : String(points),
      })
      return toWorkUnit(await getIssue(ref))
    },

    async assign(ref, assignee) {
      const issue = await getUnit(ref)
      if (kindOf(issue) !== 'item') throw new NotFound(`${ref} is not an item`)
      await jira('PUT', `/issue/${ref}/assignee`, { accountId: assignee ?? null })
      return toWorkUnit(await getUnit(ref))
    },

    async people() {
      const users = await jira<
        {
          accountId: string
          displayName: string
          accountType: string
          avatarUrls?: Record<string, string>
        }[]
      >(
        'GET',
        `/user/assignable/search?project=${encodeURIComponent(options.project)}&maxResults=1000`,
      )
      // Apps and customers show up too; only people do the work.
      return users
        .filter((u) => u.accountType === 'atlassian')
        .map((u) => {
          // Served from a public CDN, so the board shows it without the Jira token.
          const avatar = u.avatarUrls?.['48x48']
          return { id: u.accountId, name: u.displayName, ...(avatar ? { avatar } : {}) }
        })
    },

    // The project's own epic types, by hierarchy rather than name: a site may call them
    // anything. Only open ones, newest first, as Jira's parent picker offers them (D184). Each
    // carries its plan (R4): Start date and Due date, labels and components.
    async epics() {
      const [types, start] = await Promise.all([epicTypes(), startField()])
      if (types.length === 0) return []
      const asked = [
        'summary',
        'duedate',
        'labels',
        'components',
        ...(start === undefined ? [] : [start]),
      ]
      const toEpic = (i: EpicIssue): Epic => {
        const from = start === undefined ? undefined : i.fields[start]
        return {
          ref: i.key,
          title: i.fields.summary,
          plan: {
            ...(start === undefined ? {} : { start: typeof from === 'string' ? from : null }),
            ...(typeof i.fields.duedate === 'string' ? { end: i.fields.duedate } : {}),
            labels: i.fields.labels ?? [],
            components: (i.fields.components ?? []).map((c) => c.name),
          },
        }
      }
      const epics: Epic[] = []
      let nextPageToken: string | undefined
      do {
        const page = await jira<{ issues: EpicIssue[]; nextPageToken?: string }>(
          'POST',
          '/search/jql',
          {
            jql:
              `project = "${options.project}" AND issuetype in (${types.join(', ')})` +
              ' AND statusCategory != Done ORDER BY created DESC',
            fields: asked,
            maxResults: 100,
            ...(nextPageToken === undefined ? {} : { nextPageToken }),
          },
        )
        epics.push(...page.issues.map(toEpic))
        nextPageToken = page.nextPageToken
      } while (nextPageToken !== undefined)
      // The search can miss a change of ours for a few seconds (D54): one just made, renamed or
      // deleted is read off the issue itself.
      const now = ctx.clock.now().getTime()
      for (const [ref, at] of touched) {
        if (now - at > SEARCH_CATCHES_UP) {
          touched.delete(ref)
          continue
        }
        const read = await jira<EpicIssue>('GET', `/issue/${ref}?fields=${asked.join(',')}`).catch(
          (e: unknown) => {
            if (e instanceof JiraHttpError && e.status === 404) return undefined
            throw e
          },
        )
        const place = epics.findIndex((e) => e.ref === ref)
        if (read === undefined) {
          if (place !== -1) epics.splice(place, 1)
        } else if (place === -1) epics.unshift(toEpic(read))
        else epics[place] = toEpic(read)
      }
      return epics
    },

    // Epics are issues of the project's own epic type; one is made with its name alone, as in
    // Jira's own timeline (D233).
    async createEpic(title) {
      const name = titled(title)
      const type = (await epicTypes())[0]
      if (type === undefined)
        throw new InvalidInput(`${options.project} has no epic issue type to make one of`)
      const { key } = await jira<{ key: string }>('POST', '/issue', {
        fields: { project: { key: options.project }, issuetype: { id: type }, summary: name },
      })
      touched.set(key, ctx.clock.now().getTime())
      return { ref: key, title: name }
    },

    async renameEpic(ref, title) {
      const name = titled(title)
      await assertEpic(ref)
      await jira('PUT', `/issue/${ref}`, { fields: { summary: name } })
      touched.set(ref, ctx.clock.now().getTime())
      return { ref, title: name }
    },

    // Jira leaves what sat under it without a parent.
    async deleteEpic(ref) {
      await assertEpic(ref)
      await jira('DELETE', `/issue/${ref}`)
      touched.set(ref, ctx.clock.now().getTime())
    },

    // An epic's span and marks (R4). Labels and components go as add and remove, so those
    // someone put there for anything else stay.
    async planEpic(ref, change) {
      if (!ref.startsWith(`${options.project}-`))
        throw new NotFound(`${ref} is not an epic in ${options.project}`)
      const fieldsOut: Record<string, string | null> = {}
      // A site without Start date keeps only the end; doctor says so.
      const start = change.start === undefined ? undefined : await startField()
      if (start !== undefined && change.start !== undefined) fieldsOut[start] = change.start
      if (change.end !== undefined) fieldsOut['duedate'] = change.end
      const update: Record<string, unknown[]> = {}
      const labels = [
        ...(change.removeLabels ?? []).map((l) => ({ remove: l })),
        ...(change.addLabels ?? []).map((l) => ({ add: l })),
      ]
      if (labels.length > 0) update['labels'] = labels
      const components = [
        ...(change.removeComponents ?? []).map((name) => ({ remove: { name } })),
        ...(change.addComponents ?? []).map((name) => ({ add: { name } })),
      ]
      if (components.length > 0) update['components'] = components
      if (Object.keys(fieldsOut).length === 0 && Object.keys(update).length === 0) return
      try {
        await jira('PUT', `/issue/${ref}`, {
          ...(Object.keys(fieldsOut).length === 0 ? {} : { fields: fieldsOut }),
          ...(Object.keys(update).length === 0 ? {} : { update }),
        })
      } catch (e) {
        if (e instanceof JiraHttpError && e.status === 404)
          throw new NotFound(`${ref} is not an epic in ${options.project}`)
        if (e instanceof JiraHttpError && e.status === 400 && /appropriate screen/.test(e.message))
          throw new InvalidInput(
            `Jira refused ${ref}: ${await offScreen(Object.keys(fieldsOut), e.message)} not on the epic's edit screen; add ${Object.keys(fieldsOut).length > 1 ? 'them' : 'it'} to the screen in Jira`,
          )
        throw e
      }
    },

    async components() {
      return (await projectComponents()).map((c) => c.name)
    },

    async createComponent(name) {
      await jira('POST', '/component', { name, project: options.project })
    },

    async renameComponent(name, to) {
      const found = (await projectComponents()).find((c) => c.name === name)
      if (found === undefined) throw new NotFound(`there is no component ${name}`)
      await jira('PUT', `/component/${found.id}`, { name: to })
    },

    async deleteComponent(name) {
      const found = (await projectComponents()).find((c) => c.name === name)
      if (found === undefined) throw new NotFound(`there is no component ${name}`)
      await jira('DELETE', `/component/${found.id}`)
    },

    // The roadmap writes Start date, Due date and labels on epics: each one missing from the
    // epic's screen is refused there. Components take Administer projects to make.
    async roadmapDoctor(useComponents) {
      const [types, start, rights] = await Promise.all([
        epicTypes(),
        startField(),
        useComponents
          ? jira<{ permissions: Record<string, { havePermission: boolean }> }>(
              'GET',
              `/mypermissions?projectKey=${options.project}&permissions=ADMINISTER_PROJECTS`,
            )
          : Promise.resolve(undefined),
      ])
      const found: DoctorFinding[] = []
      if (types.length === 0)
        return [
          {
            level: 'warning',
            message: `project ${options.project} has no epic issue type for the roadmap to plan`,
          },
        ]
      if (start === undefined)
        found.push({
          level: 'warning',
          message: 'this Jira site has no Start date field: the roadmap writes only Due date',
        })
      const meta = await jira<{ fields?: { fieldId: string; name: string }[] }>(
        'GET',
        `/issue/createmeta/${options.project}/issuetypes/${types[0]}?maxResults=200`,
      )
      const onScreen = new Set((meta.fields ?? []).map((f) => f.fieldId))
      const names = await namesOfFields()
      for (const id of [start, 'duedate', 'labels'])
        if (id !== undefined && !onScreen.has(id))
          found.push({
            level: 'warning',
            message: `the epic's screen in ${options.project} has no ${names.get(id) ?? id} (${id}): the roadmap cannot write it; add it to the screen in Jira`,
          })
      if (
        rights !== undefined &&
        rights.permissions['ADMINISTER_PROJECTS']?.havePermission !== true
      )
        found.push({
          level: 'error',
          message: `souzu's Jira account needs Administer projects on ${options.project} to make components for the roadmap's categories`,
        })
      return found
    },

    async setEpic(ref, epic) {
      await getItem(ref)
      await jira('PUT', `/issue/${ref}`, {
        fields: { parent: epic === undefined ? null : { key: epic } },
      })
      return toWorkUnit(await getUnit(ref))
    },

    async deleteComment(target, id) {
      await getUnit(target)
      try {
        // Scoped to the issue: Jira answers 404 for a comment that belongs to another one.
        await jira('DELETE', `/issue/${target}/comment/${id}`)
      } catch (e) {
        if (e instanceof JiraHttpError && e.status === 404)
          throw new NotFound(`${target} has no comment ${id}`)
        throw e
      }
    },

    async deleteAttachment(target, id) {
      const issue = await getUnit(target)
      // The attachment API takes any id, so check it belongs to this issue first.
      if (!issue.fields.attachment.some((a) => String(a.id) === id))
        throw new NotFound(`${target} has no attachment ${id}`)
      await jira('DELETE', `/attachment/${id}`)
    },
  }
}
