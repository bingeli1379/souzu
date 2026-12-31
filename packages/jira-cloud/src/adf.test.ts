import { describe, expect, it } from 'vite-plus/test'
import {
  adfToMarkdown,
  markdownToAdf,
  mediaIds,
  mediaMapFrom,
  type AdfDoc,
  type AdfNode,
} from './adf'

const noMedia = (): Promise<string> => Promise.reject(new Error('no media expected'))
const roundTrip = async (markdown: string): Promise<string> =>
  adfToMarkdown(await markdownToAdf(markdown, noMedia))
const doc = (...content: AdfNode[]): AdfDoc => ({ type: 'doc', version: 1, content })

describe('markdown <-> ADF', () => {
  it.each([
    ['a single newline is a line break', 'first line\nsecond line'],
    ['paragraphs', 'one\n\ntwo'],
    ['headings', '# One\n\n### Three'],
    ['inline marks', 'a **b** _c_ `d` ~~e~~ [f](https://x.y) **_g_**'],
    ['lists, nested', '- one\n- two\n  1. nested\n  2. again\n- three'],
    ['a list item spanning lines', '- one\n  still one'],
    ['code keeps its text and language', '```ts\nconst a = 1\n\nconst b = "*x*"\n```'],
    ['a quote over two lines', '> first\n> second'],
    ['a rule', 'above\n\n---\n\nbelow'],
    ['snake_case is not escaped', 'set max_attempts to 3'],
    ['characters markdown would read are escaped', 'a \\*not bold\\* and 1\\[2\\]'],
    ['a line that would start a list stays text', '\\- not a list\n1\\. nor this'],
  ])('%s', async (_, markdown) => {
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  // [Jira's text with its marks, the markdown, and what is read back when a mark gave way]
  type Span = [text: string, ...marks: string[]]
  const span = ([text, ...marks]: Span): AdfNode => ({
    type: 'text',
    text,
    ...(marks.length === 0 ? {} : { marks: marks.map((type) => ({ type })) }),
  })
  const paragraph = (...spans: Span[]): AdfNode => ({ type: 'paragraph', content: spans.map(span) })
  it.each<[string, Span[], string, Span[]?]>([
    [
      'bold ending in a space',
      [['Note: ', 'strong'], ['read']],
      '**Note:** read',
      [['Note:', 'strong'], [' read']],
    ],
    [
      'bold ending in punctuation before a letter',
      [['重點：', 'strong'], ['先看這裡']],
      '**重點**：先看這裡',
      [['重點', 'strong'], ['：先看這裡']],
    ],
    [
      'bold in brackets between letters',
      [['看'], ['「重點」', 'strong'], ['再做']],
      '看「**重點**」再做',
      [['看「'], ['重點', 'strong'], ['」再做']],
    ],
    [
      'bold ending in punctuation before a space',
      [['Note:', 'strong'], [' read']],
      '**Note:** read',
    ],
    ['italic inside words', [['這是'], ['重點', 'em'], ['文字']], '這是*重點*文字'],
    ['bold italic inside words', [['un'], ['do', 'em', 'strong'], ['ing']], 'un***do***ing'],
    [
      'struck bold inside words keeps the strike',
      [['這'], ['重點', 'strong', 'strike'], ['是']],
      '這~~重點~~是',
      [['這'], ['重點', 'strike'], ['是']],
    ],
    ['a backtick in inline code', [['run '], ['a`b', 'code']], 'run ``a`b``'],
  ])('%s', async (_, spans, markdown, back = spans) => {
    expect(adfToMarkdown(doc(paragraph(...spans)))).toBe(markdown)
    expect((await markdownToAdf(markdown, noMedia)).content).toEqual([paragraph(...back)])
  })

  it.each([
    ['T\n---\nx', 'T\n\\---\nx'],
    ['T\n===', 'T\n\\==='],
    ['a | b\n--- | ---', 'a | b\n\\--- | ---'],
    ['-5 x\na - b', '-5 x\na - b'],
  ])('the lines %j stay text', async (text, markdown) => {
    const lines = text
      .split('\n')
      .flatMap((line, i): AdfNode[] => [
        ...(i === 0 ? [] : [{ type: 'hardBreak' }]),
        { type: 'text', text: line },
      ])
    expect(adfToMarkdown(doc({ type: 'paragraph', content: lines }))).toBe(markdown)
    const [back, ...rest] = (await markdownToAdf(markdown, noMedia)).content
    expect(rest).toEqual([])
    expect(back?.type).toBe('paragraph')
    expect(back?.content?.map((n) => n.text ?? '\n').join('')).toBe(text)
  })

  it('code holding fences of its own stays one block, wherever it sits', async () => {
    const text = 'a\n~~~\nx\ny\n~~~\n```ts\nz\nw\n```\nb'
    const code: AdfNode = {
      type: 'codeBlock',
      attrs: { language: 'markdown' },
      content: [{ type: 'text', text }],
    }
    const after: AdfNode = {
      type: 'paragraph',
      content: [{ type: 'text', text: 'c' }, { type: 'hardBreak' }, { type: 'text', text: 'd' }],
    }
    const original = doc(
      code,
      { type: 'bulletList', content: [{ type: 'listItem', content: [code] }] },
      { type: 'blockquote', content: [code] },
      after,
    )
    const markdown = adfToMarkdown(original)
    expect(markdown.startsWith('````markdown\n')).toBe(true)
    expect((await markdownToAdf(markdown, noMedia)).content).toEqual(original.content)
  })

  it('an image of an attachment becomes a Jira media node and comes back', async () => {
    const adf = await markdownToAdf('see\n\n![shot.png](attachment:7)', (id) =>
      Promise.resolve(`media-${id}`),
    )
    expect(adf.content[1]).toEqual({
      type: 'mediaSingle',
      attrs: { layout: 'center' },
      content: [{ type: 'media', attrs: { type: 'file', id: 'media-7', collection: '' } }],
    })
    expect(mediaIds(adf)).toEqual(['media-7'])
    expect(adfToMarkdown(adf, new Map([['media-7', { id: '7', filename: 'shot.png' }]]))).toBe(
      'see\n\n![shot.png](attachment:7)',
    )
  })

  it("an image's dragged width goes on its Jira media node and comes back", async () => {
    const markdown = 'see\n\n![shot.png](attachment:7){width=320}\n\nafter'
    const adf = await markdownToAdf(markdown, (id) => Promise.resolve(`media-${id}`))
    expect(adf.content[1]).toEqual({
      type: 'mediaSingle',
      attrs: { layout: 'center', width: 320, widthType: 'pixel' },
      content: [{ type: 'media', attrs: { type: 'file', id: 'media-7', collection: '' } }],
    })
    expect(adf.content).toHaveLength(3)
    expect(adfToMarkdown(adf, new Map([['media-7', { id: '7', filename: 'shot.png' }]]))).toBe(
      markdown,
    )
  })

  it('a width Jira keeps as a percentage is left out', () => {
    const adf = doc({
      type: 'mediaSingle',
      attrs: { layout: 'center', width: 50 },
      content: [{ type: 'media', attrs: { type: 'file', id: 'm', collection: '' } }],
    })
    expect(adfToMarkdown(adf, new Map([['m', { id: '9', filename: 'a.png' }]]))).toBe(
      '![a.png](attachment:9)',
    )
  })

  it('an image Jira wrote without alt text takes the attachment filename', () => {
    const adf = doc({
      type: 'mediaSingle',
      content: [{ type: 'media', attrs: { type: 'file', id: 'm', collection: '' } }],
    })
    expect(adfToMarkdown(adf, new Map([['m', { id: '9', filename: 'a.png' }]]))).toBe(
      '![a.png](attachment:9)',
    )
  })

  it('what markdown cannot say survives a round trip untouched', async () => {
    const mention: AdfNode = { type: 'mention', attrs: { id: 'acc-1', text: '@Eli' } }
    const table: AdfNode = {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableCell',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }],
            },
          ],
        },
      ],
    }
    const unknownImage: AdfNode = {
      type: 'mediaSingle',
      content: [{ type: 'media', attrs: { type: 'file', id: 'not-mapped', collection: '' } }],
    }
    const original = doc(
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'hi ' }, mention, { type: 'text', text: '!' }],
      },
      table,
      unknownImage,
    )

    const markdown = adfToMarkdown(original)
    expect(markdown).toMatch(/^hi \[\[embed:@Eli\|[A-Za-z0-9+/=]+\]\]!\n\n\[\[embed:table\|/)

    const edited = `${markdown}\n\nadded`
    const back = await markdownToAdf(edited, noMedia)
    expect(back.content).toEqual([
      ...original.content,
      { type: 'paragraph', content: [{ type: 'text', text: 'added' }] },
    ])
  })

  it('an embed token inside code is left as written', async () => {
    const token = adfToMarkdown(
      doc({ type: 'paragraph', content: [{ type: 'mention', attrs: { text: 'x' } }] }),
    )
    const back = await markdownToAdf(`\`${token}\``, noMedia)
    expect(back.content[0]?.content?.[0]).toMatchObject({ type: 'text', text: token })
  })

  it('formatting markdown has no form for is dropped, the text kept', () => {
    const adf = doc({
      type: 'paragraph',
      content: [{ type: 'text', text: 'under', marks: [{ type: 'underline' }] }],
    })
    expect(adfToMarkdown(adf)).toBe('under')
  })

  it('reads a missing description as empty, and skips empty paragraphs', () => {
    expect(adfToMarkdown(null)).toBe('')
    expect(
      adfToMarkdown(
        doc(
          { type: 'paragraph', content: [{ type: 'text', text: 'first' }] },
          { type: 'paragraph' },
          { type: 'paragraph', content: [{ type: 'text', text: 'third' }] },
        ),
      ),
    ).toBe('first\n\nthird')
  })
})

describe('mediaMapFrom', () => {
  const image = (id: string, alt?: string): AdfNode => ({
    type: 'mediaSingle',
    content: [
      { type: 'media', attrs: { type: 'file', id, collection: '', ...(alt ? { alt } : {}) } },
    ],
  })
  const doc = (...content: AdfNode[]): AdfDoc => ({ type: 'doc', version: 1, content })
  const files = [
    { id: '10239', filename: 'screenshot.png' },
    { id: '10240', filename: 'other.png' },
  ]

  it('reads the media id beside the attachment link', () => {
    const html =
      '<a href="/rest/api/3/attachment/content/10240" data-x="y"><img data-media-services-id="m-2"></a>'
    expect(mediaMapFrom(html, files, [doc(image('m-2'))]).get('m-2')).toEqual({
      id: '10240',
      filename: 'other.png',
    })
  })

  // How another site renders it: a plain <img>, no media id (D182).
  it('pairs plain images with the media nodes in order when there is no media id', () => {
    const html =
      '<span class="image-wrap"><img src="https://cdn.example/rest/api/3/attachment/content/10240" alt="x" /></span>' +
      '<img src="https://cdn.example/rest/api/3/attachment/content/10239" />'
    const map = mediaMapFrom(html, files, [doc(image('m-a'), image('m-b'))])
    expect(map.get('m-a')?.id).toBe('10240')
    expect(map.get('m-b')?.id).toBe('10239')
    expect(adfToMarkdown(doc(image('m-b', 'screenshot.png')), map)).toBe(
      '![screenshot.png](attachment:10239)',
    )
  })

  it("falls back to the media node's alt as its file's name", () => {
    const map = mediaMapFrom('', files, [doc(image('m-1', 'screenshot.png'))])
    expect(map.get('m-1')?.id).toBe('10239')
    // A name two files share says nothing.
    const twins = [...files, { id: '10241', filename: 'other.png' }]
    expect(mediaMapFrom('', twins, [doc(image('m-2', 'other.png'))]).has('m-2')).toBe(false)
  })
})
