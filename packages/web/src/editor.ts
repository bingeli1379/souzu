import type { EditorToolbarItem } from '@nuxt/ui'
import { ATTACHMENT_SCHEME, formatEmbed } from '@souzu/core'
import { Node, type EditorOptions } from '@tiptap/core'
import Image, { type ImageOptions } from '@tiptap/extension-image'
import { attachmentUrl, type Attachment } from './api'

// Shared by every UEditor, and module constants on purpose: a new object on each render
// makes UEditor rebuild the editor.
export const MARKDOWN_OPTIONS = { markedOptions: { gfm: true, breaks: true } }
// Text buttons rather than icons: icons would be fetched from the Iconify API at runtime,
// which an offline company network cannot reach.
export const EDITOR_TOOLBAR: EditorToolbarItem[][] = [
  [
    {
      label: 'Text',
      'aria-label': 'Text style',
      items: [
        { kind: 'paragraph', label: 'Text' },
        { kind: 'heading', level: 1, label: 'H1' },
        { kind: 'heading', level: 2, label: 'H2' },
        { kind: 'heading', level: 3, label: 'H3' },
      ],
    },
  ],
  [
    { kind: 'mark', mark: 'bold', label: 'B', 'aria-label': 'Bold' },
    { kind: 'mark', mark: 'italic', label: 'I', 'aria-label': 'Italic' },
    { kind: 'mark', mark: 'strike', label: 'S', 'aria-label': 'Strikethrough' },
    { kind: 'mark', mark: 'code', label: '<>', 'aria-label': 'Inline code' },
    { kind: 'link', label: 'Link', 'aria-label': 'Link' },
  ],
  [
    { kind: 'bulletList', label: '•', 'aria-label': 'Bullet list' },
    { kind: 'orderedList', label: '1.', 'aria-label': 'Numbered list' },
    { kind: 'blockquote', label: '❝', 'aria-label': 'Quote' },
    { kind: 'codeBlock', label: '{ }', 'aria-label': 'Code block' },
    { kind: 'horizontalRule', label: '—', 'aria-label': 'Divider' },
  ],
]

const EMBED_AT_START = /^\[\[embed:([^|\]\n]*)\|([A-Za-z0-9+/=]+)\]\]/

// Tracker content markdown cannot express (a Jira mention, a table) as one chip: it can be
// deleted but not edited, and saves back as the exact token it came from.
export const Embed: Node = Node.create({
  name: 'embed',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return { label: { default: '' }, payload: { default: '' } }
  },
  parseHTML() {
    return [
      {
        tag: 'span[data-embed]',
        getAttrs: (el) => ({ label: el.textContent, payload: el.getAttribute('data-embed') }),
      },
    ]
  },
  renderHTML({ node }) {
    return [
      'span',
      {
        class: 'embed',
        'data-embed': String(node.attrs['payload']),
        title: 'Kept from the tracker; edit it there',
      },
      String(node.attrs['label']),
    ]
  },

  markdownTokenName: 'embed',
  markdownTokenizer: {
    name: 'embed',
    level: 'inline',
    start: (src) => src.indexOf('[[embed:'),
    tokenize(src) {
      const m = EMBED_AT_START.exec(src)
      return m ? { type: 'embed', raw: m[0], label: m[1], payload: m[2] } : undefined
    },
  },
  parseMarkdown: (token) => ({
    type: 'embed',
    attrs: { label: String(token['label']), payload: String(token['payload']) },
  }),
  renderMarkdown: (node) =>
    formatEmbed(String(node.attrs?.['label'] ?? ''), String(node.attrs?.['payload'] ?? '')),
})

// A width a person dragged an image to, after it: ![alt](src){width=320}. Markdown has no
// size of its own; this is the attribute form Pandoc and kramdown read.
const SIZED_IMAGE = /^!\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"([^"\n]*)")?\)\{width=(\d+)\}/

// Keeps src as attachment:<id> so markdown saves unchanged; only the page loads the real URL.
// Dragged to a size, it keeps its proportions and saves the width.
export const AttachmentImage: Node = Image.extend<ImageOptions & { itemRef: string }>({
  addOptions() {
    return {
      ...this.parent!(),
      itemRef: '',
      resize: { enabled: true, alwaysPreserveAspectRatio: true, minWidth: 48, minHeight: 48 },
    }
  },
  addAttributes() {
    const itemRef = (): string => this.options.itemRef
    return {
      ...this.parent!(),
      // On the attribute rather than the node: the resizable view draws from attributes.
      src: {
        default: null,
        renderHTML: ({ src }) => {
          const value = String(src ?? '')
          return {
            src: value.startsWith(ATTACHMENT_SCHEME)
              ? attachmentUrl(itemRef(), value.slice(ATTACHMENT_SCHEME.length))
              : value,
          }
        },
      },
    }
  },

  markdownTokenizer: {
    name: 'image',
    level: 'inline',
    start: (src) => src.indexOf('!['),
    tokenize(src) {
      const m = SIZED_IMAGE.exec(src)
      return m
        ? {
            type: 'image',
            raw: m[0],
            text: m[1] ?? '',
            href: m[2] ?? '',
            title: m[3] ?? null,
            width: Number(m[4]),
          }
        : undefined
    },
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode('image', {
      src: token['href'],
      title: token['title'],
      alt: token['text'],
      width: typeof token['width'] === 'number' ? token['width'] : null,
    }),
  renderMarkdown: (node) => {
    const src = String(node.attrs?.['src'] ?? '')
    const alt = String(node.attrs?.['alt'] ?? '')
    const title = node.attrs?.['title'] ? ` "${String(node.attrs['title'])}"` : ''
    const width = Number(node.attrs?.['width'])
    return `![${alt}](${src}${title})${width > 0 ? `{width=${Math.round(width)}}` : ''}`
  },
})

type EditorProps = EditorOptions['editorProps']

// An image pasted or dropped into an editor becomes an attachment of the work unit, then a
// reference to it where it landed. Upload reports its own failure and resolves to nothing.
// Built once per editor, for the same reason as the extensions.
export function withImageUpload(
  props: EditorProps,
  upload: (file: File) => Promise<Attachment | undefined>,
): EditorProps {
  const imagesIn = (data: DataTransfer | null): File[] =>
    [...(data?.files ?? [])].filter((f) => f.type.startsWith('image/'))
  type View = Parameters<NonNullable<EditorProps['handlePaste']>>[0]
  const place = (view: View, files: File[], at?: number): void => {
    for (const file of files)
      void upload(file).then((attachment) => {
        const image = view.state.schema.nodes['image']
        // The dialog may have closed while the file went up; it stays in the attachments.
        if (!attachment || !image || view.isDestroyed) return
        const node = image.create({
          src: `${ATTACHMENT_SCHEME}${attachment.id}`,
          alt: attachment.filename,
        })
        const { tr, doc } = view.state
        view.dispatch(
          at === undefined
            ? tr.replaceSelectionWith(node)
            : tr.insert(Math.min(at, doc.content.size), node),
        )
      })
  }
  return {
    ...props,
    handlePaste(view, event) {
      const files = imagesIn(event.clipboardData)
      if (files.length === 0) return false
      place(view, files)
      return true
    },
    handleDrop(view, event, _slice, moved) {
      const files = moved ? [] : imagesIn(event.dataTransfer)
      if (files.length === 0) return false
      event.preventDefault()
      place(view, files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos)
      return true
    },
  }
}

// Undoes two habits of the editor's serializer that stored markdown does not share, outside
// code: a line break written as two trailing spaces (a plain newline is a line break here),
// and an underscore escaped inside a word (snake_case is never emphasis in GFM).
export function toStoredMarkdown(markdown: string): string {
  let inFence = false
  return markdown
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
      if (inFence) return line
      return line
        .replace(/ {2}$/, '')
        .split('`')
        .map((part, i) =>
          i % 2 === 1 ? part : part.replace(/(?<=[\p{L}\p{N}])\\_(?=[\p{L}\p{N}])/gu, '_'),
        )
        .join('`')
    })
    .join('\n')
}

export interface SectionDraft {
  id: string
  name: string
  text: string
}

// The texts beside the body a person can edit, as drafts, and those that changed, by id (D232).
export const draftSections = (
  sections: readonly { id?: string; name: string; body: string }[] = [],
): SectionDraft[] =>
  sections.flatMap((s) => (s.id === undefined ? [] : [{ id: s.id, name: s.name, text: s.body }]))

export function changedSections(
  drafts: readonly SectionDraft[],
  sections: readonly { id?: string; body: string }[] = [],
): Record<string, string> | undefined {
  // An untouched text is not sent: rewriting it could only lose formatting.
  const changed = drafts
    .map((d) => [d.id, toStoredMarkdown(d.text)] as const)
    .filter(([id, text]) => text !== (sections.find((s) => s.id === id)?.body ?? ''))
  return changed.length === 0 ? undefined : Object.fromEntries(changed)
}

interface Texts {
  title: string
  body: string
  sections?: readonly { id?: string; body: string }[]
}
// Whether two readings of a unit differ in nothing a person edits: moving a card gives it a new
// version too, which is no one else's edit to look over.
export function sameTexts(a: Texts, b: Texts): boolean {
  const texts = (u: Texts) =>
    JSON.stringify([
      u.title,
      u.body,
      (u.sections ?? []).flatMap((s) => (s.id ? [[s.id, s.body]] : [])),
    ])
  return texts(a) === texts(b)
}
