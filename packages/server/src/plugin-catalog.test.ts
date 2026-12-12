import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import manifest from '../package.json' with { type: 'json' }
import { offeredPlugins, officialPluginSpec } from './plugin-catalog'

// The workspace has every plugin installed at its root, so which ones count as installed is
// set here; pluginInstalled itself is tested with the loader.
const installed = new Set<string>()
vi.mock('./plugin-loader', () => ({
  pluginInstalled: (name: string) => installed.has(name),
}))

const folder = (): string => mkdtempSync(join(tmpdir(), 'souzu-catalog-'))

describe('the official plugins a settings page offers (D146)', () => {
  afterEach(() => {
    delete process.env['SOUZU_DATA_DIR']
    installed.clear()
  })

  it('lists each one for the roles it has, with what it says there', () => {
    const dir = folder()
    expect(offeredPlugins('store', dir).map((p) => [p.package, p.description])).toEqual([
      ['@souzu/sqlite', 'Files in the data folder'],
      ['@souzu/postgres', 'A database several machines reach'],
      ['@souzu/mysql', 'A MySQL database several machines reach'],
      ['@souzu/mssql', 'A SQL Server database several machines reach'],
      ['@souzu/mongodb', 'A MongoDB replica set several machines reach'],
    ])
    expect(offeredPlugins('tracker', dir).map((p) => p.package)).toEqual([
      '@souzu/sqlite',
      '@souzu/postgres',
      '@souzu/mysql',
      '@souzu/mssql',
      '@souzu/mongodb',
      '@souzu/jira-cloud',
      '@souzu/github',
      '@souzu/gitlab',
    ])
  })

  it('pins a bare official name but respects an explicit spec or a third-party name', () => {
    expect(officialPluginSpec('@souzu/postgres')).toBe(`@souzu/postgres@${manifest.version}`)
    expect(officialPluginSpec('@souzu/postgres@beta')).toBe('@souzu/postgres@beta')
    expect(officialPluginSpec('@example/plugin')).toBe('@example/plugin')
    expect(officialPluginSpec('file:./plugin.tgz')).toBe('file:./plugin.tgz')
  })

  it('gives the command that installs one into this instance when it is missing', () => {
    const dir = folder()
    installed.add('@souzu/sqlite')
    const store = () => offeredPlugins('store', dir).map((p) => [p.label, p.installed, p.install])
    expect(store()).toEqual([
      ['SQLite', true, undefined],
      [
        'Postgres',
        false,
        `souzu plugin add @souzu/postgres@${manifest.version} --config ${join(dir, 'souzu.config.jsonc')}`,
      ],
      [
        'MySQL',
        false,
        `souzu plugin add @souzu/mysql@${manifest.version} --config ${join(dir, 'souzu.config.jsonc')}`,
      ],
      [
        'SQL Server',
        false,
        `souzu plugin add @souzu/mssql@${manifest.version} --config ${join(dir, 'souzu.config.jsonc')}`,
      ],
      [
        'MongoDB',
        false,
        `souzu plugin add @souzu/mongodb@${manifest.version} --config ${join(dir, 'souzu.config.jsonc')}`,
      ],
    ])
    // The instance's own home: the command finds it without --config (D112).
    process.env['SOUZU_DATA_DIR'] = dir
    expect(store()[1]?.[2]).toBe(`souzu plugin add @souzu/postgres@${manifest.version}`)
  })
})
