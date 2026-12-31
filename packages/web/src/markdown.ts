import { ATTACHMENT_SCHEME, EMBED_PATTERN } from '@souzu/core'
import MarkdownIt from 'markdown-it'
import { attachmentUrl } from './api'
import { writeClipboard } from './clipboard'

// html: false escapes any HTML in a ticket, and markdown-it refuses javascript: links, so
// the output is safe for v-html. linkify stays off: it would split an embed token whose
// label is a URL. breaks: a single newline is a line break, as trackers store it.
const md = new MarkdownIt({ html: false, linkify: false, breaks: true })

const renderImage = md.renderer.rules.image!
md.renderer.rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx]!
  // A dragged width follows the image as text, {width=320} (editor.ts): it becomes the
  // image's width instead of showing.
  const next = tokens[idx + 1]
  const sized = next?.type === 'text' ? /^\{width=(\d+)\}/.exec(next.content) : null
  if (next && sized) {
    token.attrSet('width', sized[1]!)
    next.content = next.content.slice(sized[0].length)
  }
  const src = String(token.attrGet('src') ?? '')
  if (src.startsWith(ATTACHMENT_SCHEME))
    token.attrSet(
      'src',
      attachmentUrl((env as { ref: string }).ref, src.slice(ATTACHMENT_SCHEME.length)),
    )
  const image = renderImage(tokens, idx, options, env, self)
  // Shown capped in size (main.css), so a click opens it whole. Not inside a link of its own:
  // an <a> in an <a> is not valid HTML.
  let depth = 0
  for (let i = idx - 1; i >= 0; i--)
    if (tokens[i]!.type === 'link_open') depth++
    else if (tokens[i]!.type === 'link_close') depth--
  if (depth > 0) return image
  return `<a href="${md.utils.escapeHtml(String(token.attrGet('src')))}" target="_blank" rel="noopener noreferrer">${image}</a>`
}

// A code block gets a Copy button in its corner; copyCode below answers it for every page.
for (const rule of ['fence', 'code_block'] as const) {
  const render = md.renderer.rules[rule]!
  md.renderer.rules[rule] = (tokens, idx, options, env, self) =>
    `<div class="code-block"><button type="button" class="copy-code">Copy</button>${render(tokens, idx, options, env, self)}</div>`
}

// An image in rendered markdown sits in a link to itself, so it can still open in a tab of its
// own with a modifier key or a middle click. A plain click shows it in the page instead: the
// image the click landed on, or nothing for a click anywhere else, or on an image inside a link
// someone wrote, which goes where they pointed it.
export function clickedImage(e: MouseEvent): { src: string; alt: string } | undefined {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return undefined
  const img = (e.target as Element | null)?.closest?.('.markdown img')
  if (!(img instanceof HTMLImageElement) || img.closest('.ProseMirror')) return undefined
  if (img.parentElement?.getAttribute('href') !== img.getAttribute('src')) return undefined
  e.preventDefault()
  return { src: img.getAttribute('src') ?? '', alt: img.alt }
}

// One listener for the whole page, since the blocks come in through v-html.
export function copyCode(e: MouseEvent): void {
  const button = (e.target as Element | null)?.closest?.('.copy-code')
  const code = button?.parentElement?.querySelector('pre')?.textContent
  if (!button || code == null) return
  const say = (text: string): void => {
    button.textContent = text
    setTimeout(() => (button.textContent = 'Copy'), 1500)
  }
  writeClipboard(code).then(
    () => say('Copied'),
    () => say('Select it to copy'),
  )
}

md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
  tokens[idx]!.attrSet('target', '_blank')
  tokens[idx]!.attrSet('rel', 'noopener noreferrer')
  return self.renderToken(tokens, idx, options)
}

// Content the tracker keeps but markdown cannot show (a Jira mention, a table) is a chip.
// The label was escaped by markdown-it along with the rest of the text.
export function renderMarkdown(source: string, ref: string): string {
  return md
    .render(source, { ref })
    .replace(
      EMBED_PATTERN,
      (_, label: string) =>
        `<span class="embed" title="Kept from the tracker; edit it there">${label}</span>`,
    )
}
