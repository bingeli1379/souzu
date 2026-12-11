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

const folder = (): string => mkdtempSync(join(tmpdir(), 'tasuki-catalog-'))

describe('the official plugins a settings page offers (D146)', () => {
  afterEach(() => {
    delete process.env['TASUKI_DATA_DIR']
    installed.clear()
  })

  it('lists each one for the roles it has, with what it says there', () => {
    const dir = folder()
    expect(offeredPlugins('store', dir).map((p) => [p.package, p.description])).toEqual([
      ['@bingeli1379/sqlite', 'Files in the data folder'],
      ['@bingeli1379/postgres', 'A database several machines reach'],
      ['@bingeli1379/mysql', 'A MySQL database several machines reach'],
      ['@bingeli1379/mssql', 'A SQL Server database several machines reach'],
      ['@bingeli1379/mongodb', 'A MongoDB replica set several machines reach'],
    ])
    expect(offeredPlugins('tracker', dir).map((p) => p.package)).toEqual([
      '@bingeli1379/sqlite',
      '@bingeli1379/postgres',
      '@bingeli1379/mysql',
      '@bingeli1379/mssql',
      '@bingeli1379/mongodb',
      '@bingeli1379/jira-cloud',
      '@bingeli1379/github',
      '@bingeli1379/gitlab',
    ])
  })

  it('pins a bare official name but respects an explicit spec or a third-party name', () => {
    expect(officialPluginSpec('@bingeli1379/postgres')).toBe(
      `@bingeli1379/postgres@${manifest.version}`,
    )
    expect(officialPluginSpec('@bingeli1379/postgres@beta')).toBe('@bingeli1379/postgres@beta')
    expect(officialPluginSpec('@example/plugin')).toBe('@example/plugin')
    expect(officialPluginSpec('file:./plugin.tgz')).toBe('file:./plugin.tgz')
  })

  it('gives the command that installs one into this instance when it is missing', () => {
    const dir = folder()
    installed.add('@bingeli1379/sqlite')
    const store = () => offeredPlugins('store', dir).map((p) => [p.label, p.installed, p.install])
    expect(store()).toEqual([
      ['SQLite', true, undefined],
      [
        'Postgres',
        false,
        `tasuki plugin add @bingeli1379/postgres@${manifest.version} --config ${join(dir, 'tasuki.config.jsonc')}`,
      ],
      [
        'MySQL',
        false,
        `tasuki plugin add @bingeli1379/mysql@${manifest.version} --config ${join(dir, 'tasuki.config.jsonc')}`,
      ],
      [
        'SQL Server',
        false,
        `tasuki plugin add @bingeli1379/mssql@${manifest.version} --config ${join(dir, 'tasuki.config.jsonc')}`,
      ],
      [
        'MongoDB',
        false,
        `tasuki plugin add @bingeli1379/mongodb@${manifest.version} --config ${join(dir, 'tasuki.config.jsonc')}`,
      ],
    ])
    // The instance's own home: the command finds it without --config (D112).
    process.env['TASUKI_DATA_DIR'] = dir
    expect(store()[1]?.[2]).toBe(`tasuki plugin add @bingeli1379/postgres@${manifest.version}`)
  })
})
