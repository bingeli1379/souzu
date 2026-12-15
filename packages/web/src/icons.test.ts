import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'

// An icon left off the bundle is fetched from the Iconify API when the page opens, and a
// company network without the internet shows a blank there (D68); the build does not notice.
test('every lucide icon the board uses is bundled', () => {
  const src = join(import.meta.dirname)
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) =>
    /\.(vue|ts)$/.test(f),
  )
  const used = new Set(
    files.flatMap((f) => readFileSync(join(src, f), 'utf8').match(/i-lucide-[a-z0-9-]+/g) ?? []),
  )
  const config = readFileSync(join(src, '../vite.config.ts'), 'utf8')
  const bundled = new Set(config.match(/i-lucide-[a-z0-9-]+/g))
  expect([...used].filter((i) => !bundled.has(i))).toEqual([])
})
