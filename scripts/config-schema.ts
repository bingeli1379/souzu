// Writes the JSON Schema editors read souzu.config.jsonc with, generated from the schema the
// engine validates the file against, so the two never differ (D165). The CLI build runs it.
// Usage: node scripts/config-schema.ts <file>; @souzu/server has to be built first.
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { configJsonSchema } from '../packages/server/dist/index.mjs'

const out = process.argv[2]
if (out === undefined) throw new Error('usage: node scripts/config-schema.ts <file>')
writeFileSync(resolve(out), `${JSON.stringify(configJsonSchema(), null, 2)}\n`)
