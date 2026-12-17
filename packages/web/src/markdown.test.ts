import { describe, expect, it } from 'vite-plus/test'
import { renderMarkdown } from './markdown'

describe('renderMarkdown', () => {
  it('gives a fenced or indented code block a Copy button, inline code none', () => {
    const fenced = renderMarkdown('```ts\nconst x = 1\n```', 'T-1')
    expect(fenced).toContain(
      '<div class="code-block"><button type="button" class="copy-code">Copy</button><pre>',
    )
    expect(renderMarkdown('    indented', 'T-1')).toContain('class="copy-code"')
    expect(renderMarkdown('some `code` inline', 'T-1')).not.toContain('copy-code')
  })

  it('opens an image whole from a link, unless it already sits in one', () => {
    expect(renderMarkdown('![shot](https://x.test/a.png)', 'T-1')).toContain(
      '<a href="https://x.test/a.png" target="_blank" rel="noopener noreferrer"><img src="https://x.test/a.png" alt="shot"></a>',
    )
    const linked = renderMarkdown('[![shot](https://x.test/a.png)](https://y.test)', 'T-1')
    expect(linked.match(/<a /g)).toHaveLength(1)
  })
  it('gives an image the width it was dragged to, instead of showing it as text', () => {
    const html = renderMarkdown('![shot](https://x.test/a.png){width=320} after', 'T-1')
    expect(html).toContain('<img src="https://x.test/a.png" alt="shot" width="320">')
    expect(html).not.toContain('{width')
    expect(html).toContain('</a> after')
  })
})
