import { ATTACHMENT_SCHEME, EMBED_PATTERN, formatEmbed } from '@souzu/core'
import { markdownToAdf as parseMarkdown } from 'marklassian'

export interface AdfNode {
  type: string
  text?: string
  attrs?: Record<string, unknown>
  content?: AdfNode[]
  marks?: { type: string; attrs?: Record<string, unknown> }[]
}

export interface AdfDoc {
  type: 'doc'
  version: 1
  content: AdfNode[]
}

// What a Jira media node (an image in a description) points at, keyed by its media id.
export type MediaMap = ReadonlyMap<string, { id: string; filename: string }>

// Turns ![alt](attachment:<id>) into the Jira media id of that attachment.
export type MediaResolver = (attachmentId: string) => Promise<string>

const INLINE_TYPES = new Set([
  'text',
  'hardBreak',
  'mention',
  'emoji',
  'date',
  'status',
  'inlineCard',
  'mediaInline',
  'placeholder',
  'inlineExtension',
])

// ADF attributes are untyped JSON; read one as text only when it is text.
const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback

const encode = (node: AdfNode): string =>
  Buffer.from(JSON.stringify(node), 'utf8').toString('base64')
const decode = (payload: string): AdfNode =>
  JSON.parse(Buffer.from(payload, 'base64').toString('utf8')) as AdfNode

function embedLabel(node: AdfNode): string {
  const a = node.attrs ?? {}
  switch (node.type) {
    case 'mention':
      return `@${str(a['text']).replace(/^@/, '')}`
    case 'emoji':
      return str(a['text'], str(a['shortName'], 'emoji'))
    case 'date':
      return new Date(Number(a['timestamp'])).toISOString().slice(0, 10)
    case 'status':
      return str(a['text'], 'status')
    case 'inlineCard':
    case 'blockCard':
    case 'embedCard':
      return str(a['url'], node.type)
    default:
      return node.type
  }
}

const embed = (node: AdfNode): string => formatEmbed(embedLabel(node), encode(node))

// ---- ADF -> markdown ----

function escapeText(text: string): string {
  return (
    text
      .replace(/[\\`*[\]~<]/g, '\\$&')
      // An underscore inside a word is not emphasis in GFM, so snake_case stays readable.
      .replace(/(^|[^\p{L}\p{N}])_|_(?=$|[^\p{L}\p{N}])/gu, (m) => m.replace('_', '\\_'))
  )
}

// Line starts that markdown would read as a block (heading, list, quote, rule, the line under a
// heading or a table's header). A backslash only escapes punctuation, so a numbered line escapes
// its dot, not the digit.
const escapeLineStarts = (text: string): string =>
  text
    .replace(/^(\s*)(#{1,6}(?:\s|$)|>|[-+]\s|[-+=|:][-=|: \t]*$)/gm, '$1\\$2')
    .replace(/^(\s*\d+)([.)](?:\s|$))/gm, '$1\\$2')

const STRONG = 1
const EM = 2
const STRIKE = 4
const MARK_BITS: Record<string, number> = { strong: STRONG, em: EM, strike: STRIKE }

// One character with the marks it carries, or a piece already written, e.g. a link.
interface Piece {
  text: string
  marks: number
  written?: true
}

const isSpace = (p: Piece | undefined): boolean => p === undefined || /^\s$/.test(p.text)
const isPunctuation = (p: Piece | undefined): boolean =>
  p?.written === true || (p !== undefined && /^[\p{P}\p{S}]$/u.test(p.text))
const isWord = (p: Piece | undefined): boolean => !isSpace(p) && !isPunctuation(p)

const runEnd = (pieces: readonly Piece[], from: number, to: number, bit: number): number => {
  let end = from
  while (end < to && (pieces[end]!.marks & bit) !== 0) end++
  return end
}

const runsOf = (pieces: readonly Piece[], bit: number): [from: number, to: number][] => {
  const runs: [number, number][] = []
  for (let i = 0; i < pieces.length; i++) {
    const to = runEnd(pieces, i, pieces.length, bit)
    if (to > i) runs.push([i, to])
    i = to
  }
  return runs
}

const unmark = (pieces: readonly Piece[], from: number, to: number, bit: number): void => {
  for (const p of pieces.slice(from, to)) p.marks &= ~bit
}

// Markdown reads ** as a marker only with no space on its inner side, and with punctuation
// there only when no letter is on its outer side: **Note:**read stays as typed, common in
// Chinese, which has no spaces. The mark gives up those characters at its edges, so the words
// keep it and no asterisk shows.
function fitMarks(pieces: readonly Piece[], bit: number): void {
  // The parser behind markdownToAdf does not count ~ as punctuation, so ~~ is like a letter.
  const struck = (p: Piece | undefined): number => (p?.marks ?? 0) & STRIKE
  const fits = (inner: Piece | undefined, outer: Piece | undefined): boolean =>
    !isSpace(inner) &&
    !(
      isPunctuation(inner) &&
      (isWord(outer) || (bit !== STRIKE && struck(inner) !== struck(outer)))
    )
  for (const [start, stop] of runsOf(pieces, bit)) {
    let from = start
    let to = stop
    while (from < to && !fits(pieces[from], pieces[from - 1])) from++
    while (to > from && !fits(pieces[to - 1], pieces[to])) to--
    unmark(pieces, start, from, bit)
    unmark(pieces, to, stop, bit)
  }
}

// Markers of two marks meeting inside a word, or marks that overlap without one holding the
// other, are read in ways nobody meant. There the strike stays before bold, and bold before
// italic.
function untangle(pieces: readonly Piece[]): void {
  fitMarks(pieces, STRIKE)
  fitMarks(pieces, STRONG)
  const strikes = runsOf(pieces, STRIKE)
  for (const [from, to] of runsOf(pieces, STRONG))
    for (const [start, stop] of strikes) {
      if (stop <= from || start >= to) continue
      const crosses = (start < from && stop < to) || (start > from && stop > to)
      const meets =
        (start === from && isWord(pieces[from - 1])) || (stop === to && isWord(pieces[to]))
      if (crosses || meets) unmark(pieces, Math.max(from, start), Math.min(to, stop), STRONG)
    }
  fitMarks(pieces, STRONG)
  fitMarks(pieces, EM)
  const strongs = runsOf(pieces, STRONG)
  for (const [from, to] of runsOf(pieces, EM)) {
    const inWord = isWord(pieces[from - 1]) || isWord(pieces[to])
    const whole = strongs.some(([start, stop]) => start === from && stop === to)
    const held = pieces.slice(from, to).map((p) => p.marks & ~EM)
    const beside = [pieces[from - 1], pieces[to]].some((p) => (p?.marks ?? 0) !== 0)
    const alone = !beside && held.every((marks) => marks === (whole ? STRONG : 0))
    // Three deep, marklassian hands the inner markers back as text.
    const deep = held.includes(STRONG | STRIKE)
    if (deep || (inWord ? !alone : held.some((marks) => marks !== held[0])))
      unmark(pieces, from, to, EM)
  }
}

function writeMarks(pieces: readonly Piece[], from: number, to: number, within: number): string {
  let out = ''
  let plain = ''
  const flush = (): void => {
    out += escapeText(plain)
    plain = ''
  }
  for (let i = from; i < to;) {
    const piece = pieces[i]!
    const own = [STRONG, EM, STRIKE].filter((bit) => (piece.marks & ~within & bit) !== 0)
    if (own.length === 0) {
      if (piece.written === true) {
        flush()
        out += piece.text
      } else plain += piece.text
      i++
      continue
    }
    flush()
    // The mark that goes on longest is the outer one.
    const [bit, end] = own
      .map((b) => [b, runEnd(pieces, i, to, b)] as const)
      .reduce((a, b) => (b[1] > a[1] ? b : a))
    // An underscore inside a word is not emphasis.
    const inWord = isWord(pieces[i - 1]) || isWord(pieces[end])
    const marker = bit === STRONG ? '**' : bit === STRIKE ? '~~' : inWord ? '*' : '_'
    out += marker + writeMarks(pieces, i, end, within | bit) + marker
    i = end
  }
  flush()
  return out
}

const longestTicks = (text: string): number =>
  Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))

function code(text: string): string {
  const fence = '`'.repeat(longestTicks(text) + 1)
  const pad = /^`|`$/.test(text) ? ' ' : ''
  return `${fence}${pad}${text}${pad}${fence}`
}

function piecesOf(node: AdfNode): Piece[] {
  if (node.type === 'hardBreak') return [{ text: '\n', marks: 0 }]
  if (node.type !== 'text') return [{ text: embed(node), marks: 0, written: true }]
  const marks = node.marks ?? []
  const text = node.text ?? ''
  const link = marks.find((m) => m.type === 'link')
  const isInlineCode = marks.some((m) => m.type === 'code')
  const bits = marks.reduce((all, m) => all | (MARK_BITS[m.type] ?? 0), 0)
  // Jira's code carries no other mark but a link.
  const own: Piece[] = isInlineCode
    ? [{ text: code(text), marks: 0, written: true }]
    : Array.from(text, (char) => ({ text: char, marks: bits }))
  if (link === undefined) return own
  return [{ text: `[${withMarks(own)}](${str(link.attrs?.['href'])})`, marks: 0, written: true }]
}

function withMarks(pieces: Piece[]): string {
  untangle(pieces)
  return writeMarks(pieces, 0, pieces.length, 0)
}

const inline = (nodes: AdfNode[] | undefined): string =>
  escapeLineStarts(withMarks((nodes ?? []).flatMap(piecesOf)))

const indent = (text: string, by: number): string =>
  text
    .split('\n')
    .map((line, i) => (i === 0 || line === '' ? line : ' '.repeat(by) + line))
    .join('\n')

function media(node: AdfNode, mediaMap: MediaMap): string | undefined {
  const m = node.content?.find((c) => c.type === 'media')
  if (m?.attrs?.['type'] !== 'file') return undefined
  const target = mediaMap.get(String(m.attrs['id']))
  if (!target) return undefined
  const alt = typeof m.attrs['alt'] === 'string' ? m.attrs['alt'] : target.filename
  // A width set in pixels, by dragging in Jira or on the board, is kept; a percentage one has
  // no markdown form and is dropped.
  const width = node.attrs?.['widthType'] === 'pixel' ? Number(node.attrs['width']) : NaN
  const sized = width > 0 ? `{width=${Math.round(width)}}` : ''
  return `![${escapeText(alt)}](${ATTACHMENT_SCHEME}${target.id})${sized}`
}

function block(node: AdfNode, mediaMap: MediaMap): string | undefined {
  switch (node.type) {
    case 'paragraph': {
      const text = inline(node.content)
      return text === '' ? undefined : text
    }
    case 'heading':
      return `${'#'.repeat(Number(node.attrs?.['level'] ?? 1))} ${inline(node.content)}`
    case 'bulletList':
    case 'orderedList': {
      let n = Number(node.attrs?.['order'] ?? 1)
      return (node.content ?? [])
        .map((item) => {
          const marker = node.type === 'bulletList' ? '-' : `${n++}.`
          const body = (item.content ?? [])
            .map((child) => block(child, mediaMap))
            .filter((b) => b !== undefined)
            .join('\n')
          return `${marker} ${indent(body, marker.length + 1)}`
        })
        .join('\n')
    }
    case 'codeBlock': {
      const text = (node.content ?? []).map((t) => t.text ?? '').join('')
      const fence = '`'.repeat(Math.max(3, longestTicks(text) + 1))
      return `${fence}${str(node.attrs?.['language'])}\n${text}\n${fence}`
    }
    case 'blockquote':
      return blocks(node.content, mediaMap)
        .split('\n')
        .map((line) => (line === '' ? '>' : `> ${line}`))
        .join('\n')
    case 'rule':
      return '---'
    case 'mediaSingle':
      return media(node, mediaMap) ?? embed(node)
    default:
      return embed(node)
  }
}

function blocks(nodes: AdfNode[] | undefined, mediaMap: MediaMap): string {
  return (nodes ?? [])
    .map((n) => block(n, mediaMap))
    .filter((b) => b !== undefined)
    .join('\n\n')
}

// Underline, colour, sub/superscript and alignment have no markdown form and are dropped (D61).
export function adfToMarkdown(
  doc: AdfDoc | null | undefined,
  mediaMap: MediaMap = new Map(),
): string {
  return blocks(doc?.content, mediaMap)
}

// Media ids of every image the document embeds, to decide whether a lookup is needed.
export function mediaIds(doc: AdfDoc | null | undefined): string[] {
  return fileMedia([doc]).map((m) => m.id)
}

function fileMedia(docs: readonly (AdfDoc | null | undefined)[]): { id: string; alt?: string }[] {
  const found: { id: string; alt?: string }[] = []
  const walk = (n: AdfNode): void => {
    if (n.type === 'media' && n.attrs?.['type'] === 'file') {
      const alt = n.attrs['alt']
      found.push({ id: String(n.attrs['id']), ...(typeof alt === 'string' ? { alt } : {}) })
    }
    n.content?.forEach(walk)
  }
  for (const doc of docs) doc?.content.forEach(walk)
  return found
}

// Only the rendered HTML pairs an image's media id with its attachment id, and Jira renders it
// two ways. One carries the media id beside the attachment link. The other is a plain <img>
// with no media id (seen on another site, 2026-12-15, D182): there the images line up with the
// document's media nodes in order, and failing that a media node's alt is its file's name.
export function mediaMapFrom(
  html: string | null | undefined,
  attachments: readonly { id: string; filename: string }[],
  docs: readonly (AdfDoc | null | undefined)[],
): MediaMap {
  const byId = new Map(attachments.map((a) => [String(a.id), a]))
  const map = new Map<string, { id: string; filename: string }>()
  const put = (mediaId: string, attachmentId: string | undefined): void => {
    const a = attachmentId === undefined ? undefined : byId.get(attachmentId)
    if (a && !map.has(mediaId)) map.set(mediaId, { id: String(a.id), filename: a.filename })
  }
  const text = html ?? ''
  for (const m of text.matchAll(
    /href="\/rest\/api\/3\/attachment\/content\/(\d+)"[^]*?data-media-services-id="([^"]+)"/g,
  ))
    put(m[2]!, m[1])
  const media = fileMedia(docs)
  const images = [...text.matchAll(/<img\b[^>]*\bsrc="[^"]*\/attachment\/content\/(\d+)"/g)]
  if (images.length === media.length) media.forEach((m, i) => put(m.id, images[i]![1]))
  for (const m of media) {
    const named = attachments.filter((a) => a.filename === m.alt)
    if (named.length === 1) put(m.id, String(named[0]!.id))
  }
  return map
}

// ---- markdown -> ADF ----

// Where a line's own text starts, inside any quotes and list items.
const PREFIX = /^(?:\s*(?:>|(?:[-+*]|\d+[.)])\s))*\s*/
// A line of backticks with one more after them is code in a sentence, not a fence.
const FENCE = /^(`{3,}(?=[^`]*$)|~{3,})/
const BLOCK_START = /^\s*([-+*]\s|\d+[.)]\s|#{1,6}\s|```|~~~|>|\||(-{3,}|\*{3,}|_{3,}|=+)\s*$)/

// People press Enter for a new line, so a single newline inside a paragraph becomes a
// markdown hard break (a trailing backslash). Code blocks and block starts are left alone.
function hardenLineBreaks(markdown: string): string {
  const lines = markdown.split('\n')
  // The marker of the code block a line is in, which only as many of the same or more close.
  let fence: string | undefined
  return lines
    .map((line, i) => {
      if (fence !== undefined) {
        const text = line.replace(/^[\s>]*/, '').trimEnd()
        if (text.startsWith(fence) && text === text.charAt(0).repeat(text.length)) fence = undefined
        return line
      }
      fence = FENCE.exec(line.replace(PREFIX, ''))?.[1]
      const next = lines[i + 1]
      if (fence !== undefined || next === undefined || line.trim() === '' || next.trim() === '')
        return line
      if (/^\s*(#{1,6}\s|\||(-{3,}|\*{3,}|_{3,}|=+)\s*$)/.test(line)) return line
      const quoted = /^\s*>/.test(line) && /^\s*>/.test(next)
      const nextContent = quoted ? next.replace(/^\s*>\s?/, '') : next
      if (nextContent.trim() === '' || (!quoted && BLOCK_START.test(next))) return line
      if (quoted && BLOCK_START.test(nextContent)) return line
      return line.endsWith('\\') ? line : `${line}\\`
    })
    .join('\n')
}

const PLACEHOLDER = /SOUZUEMBED(\d+)X/g

function isCode(node: AdfNode): boolean {
  return node.marks?.some((m) => m.type === 'code') ?? false
}

// Puts embedded nodes back where their placeholders sit; inside code they stay as written.
function restoreEmbeds(nodes: AdfNode[], embeds: string[], inCode: boolean): AdfNode[] {
  return nodes.flatMap((node): AdfNode[] => {
    if (node.type === 'text' && node.text !== undefined) {
      if (inCode || isCode(node))
        return [
          { ...node, text: node.text.replace(PLACEHOLDER, (_, i) => embeds[Number(i)] ?? '') },
        ]
      const out: AdfNode[] = []
      let last = 0
      for (const m of node.text.matchAll(PLACEHOLDER)) {
        if (m.index > last) out.push({ ...node, text: node.text.slice(last, m.index) })
        const token = embeds[Number(m[1])] ?? ''
        const [, , payload] = [...token.matchAll(EMBED_PATTERN)][0] ?? []
        out.push(payload === undefined ? { type: 'text', text: token } : decode(payload))
        last = m.index + m[0].length
      }
      if (last < node.text.length) out.push({ ...node, text: node.text.slice(last) })
      return out
    }
    if (!node.content) return [node]
    const content = restoreEmbeds(node.content, embeds, inCode || node.type === 'codeBlock')
    // A paragraph holding nothing but a block-level embed is that block again.
    if (node.type === 'paragraph' && content.length === 1 && !INLINE_TYPES.has(content[0]!.type))
      return [content[0]!]
    return [{ ...node, content }]
  })
}

// The width after an attachment image rides in its URL through the parser, which would
// otherwise leave {width=320} behind as text, and lands on the mediaSingle around it.
const SIZED_ATTACHMENT = /(\]\(attachment:[^)\s]+)\)\{width=(\d+)\}/g
const WIDTH_IN_URL = /#width=(\d+)$/

async function resolveMedia(node: AdfNode, resolve: MediaResolver): Promise<AdfNode> {
  if (node.type === 'mediaSingle') {
    const url = str(node.content?.[0]?.attrs?.['url'])
    const width = WIDTH_IN_URL.exec(url)
    if (width) {
      const [media] = node.content!
      return {
        ...node,
        attrs: { ...node.attrs, width: Number(width[1]), widthType: 'pixel' },
        content: [
          await resolveMedia(
            { ...media!, attrs: { ...media!.attrs, url: url.slice(0, width.index) } },
            resolve,
          ),
        ],
      }
    }
  }
  if (node.type === 'media' && node.attrs?.['type'] === 'external') {
    const url = str(node.attrs['url'])
    if (url.startsWith(ATTACHMENT_SCHEME)) {
      // No alt: Jira's renderer silently drops a media node that has one (D61), so the
      // image would vanish from the issue page. Reading back uses the attachment's filename.
      return {
        type: 'media',
        attrs: {
          type: 'file',
          id: await resolve(url.slice(ATTACHMENT_SCHEME.length)),
          collection: '',
        },
      }
    }
  }
  if (!node.content) return node
  return { ...node, content: await Promise.all(node.content.map((c) => resolveMedia(c, resolve))) }
}

export async function markdownToAdf(markdown: string, resolve: MediaResolver): Promise<AdfDoc> {
  const embeds: string[] = []
  const withPlaceholders = markdown.replace(EMBED_PATTERN, (token) => {
    embeds.push(token)
    return `SOUZUEMBED${embeds.length - 1}X`
  })
  const doc = parseMarkdown(
    hardenLineBreaks(withPlaceholders.replace(SIZED_ATTACHMENT, '$1#width=$2)')),
  ) as AdfDoc
  const content = restoreEmbeds(doc.content, embeds, false)
  return {
    type: 'doc',
    version: 1,
    content: await Promise.all(content.map((n) => resolveMedia(n, resolve))),
  }
}
