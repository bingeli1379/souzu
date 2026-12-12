import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { pluginAdd } from './plugin-add'

// A plugin as a local folder, which npm installs without a registry.
function pluginFolder(root: string): string {
  const dir = join(root, 'souzu-plugin-demo')
  mkdirSync(dir)
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'souzu-plugin-demo', version: '1.0.0', main: 'index.js' }),
  )
  writeFileSync(join(dir, 'index.js'), 'module.exports = {}\n')
  return dir
}

const resolvesFrom = (dir: string): string =>
  createRequire(join(dir, 'package.json')).resolve('souzu-plugin-demo')

describe('souzu plugin add (D146)', () => {
  afterEach(() => {
    delete process.env['SOUZU_DATA_DIR']
  })

  it("installs into the instance's home, made with a package.json when missing", () => {
    const root = mkdtempSync(join(tmpdir(), 'souzu-plugin-'))
    const home = join(root, 'home')
    process.env['SOUZU_DATA_DIR'] = home
    expect(pluginAdd(pluginFolder(root))).toBe(home)
    const manifest = JSON.parse(readFileSync(join(home, 'package.json'), 'utf8'))
    expect(manifest.dependencies).toHaveProperty('souzu-plugin-demo')
    expect(resolvesFrom(home)).toContain('souzu-plugin-demo')
  }, 60_000)

  it('installs next to --config instead, so another instance on the machine does not see it', () => {
    const root = mkdtempSync(join(tmpdir(), 'souzu-plugin-'))
    const home = join(root, 'home')
    process.env['SOUZU_DATA_DIR'] = home
    const other = join(root, 'other')
    expect(pluginAdd(pluginFolder(root), join(other, 'souzu.config.jsonc'))).toBe(other)
    expect(resolvesFrom(other)).toContain('souzu-plugin-demo')
    expect(() => resolvesFrom(home)).toThrow()
  }, 60_000)

  it('keeps a package.json that is already there', () => {
    const root = mkdtempSync(join(tmpdir(), 'souzu-plugin-'))
    const home = join(root, 'home')
    mkdirSync(home)
    writeFileSync(join(home, 'package.json'), JSON.stringify({ private: true, name: 'mine' }))
    process.env['SOUZU_DATA_DIR'] = home
    pluginAdd(pluginFolder(root))
    const manifest = JSON.parse(readFileSync(join(home, 'package.json'), 'utf8'))
    expect(manifest.name).toBe('mine')
    expect(manifest.dependencies).toHaveProperty('souzu-plugin-demo')
  }, 60_000)
})
