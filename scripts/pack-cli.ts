// Packs the CLI and every package it ships with, and installs them from the tarballs into the
// folder given, the way npm will install @souzu/cli once it is published (S14). Both the
// container image and verify-cli-install.ts take the CLI from here.
// Usage: node scripts/pack-cli.ts <folder>; the bin is then <folder>/node_modules/.bin/souzu.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const PACKAGES = [
  'core',
  'store-rows',
  'git-client',
  'server',
  'sqlite',
  'jira-cloud',
  'claude-cli',
  'codex-cli',
  'fake-runner',
  'auth-builtin',
  'auth-http',
  'cli',
]

const target = process.argv[2]
if (target === undefined) throw new Error('usage: node scripts/pack-cli.ts <folder> [--no-install]')
// The image packs on the build machine and installs on each target platform (D191).
const install = !process.argv.includes('--no-install')
const root = resolve(import.meta.dirname, '..')
const app = resolve(target)
const tarballs = join(app, 'tarballs')
mkdirSync(tarballs, { recursive: true })

const run = (cmd: string, args: string[], cwd: string): void => {
  execFileSync(cmd, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] })
}

const tarball = (name: string): string => `file:${join(tarballs, `souzu-${name}.tgz`)}`
for (const pkg of PACKAGES)
  run('pnpm', ['pack', '--out', join(tarballs, `souzu-${pkg}.tgz`)], join(root, 'packages', pkg))
// Resolve workspace dependencies from this build so the image can be built before npm publication.
const overrides = Object.fromEntries(PACKAGES.map((p) => [`@souzu/${p}`, tarball(p)]))
writeFileSync(
  join(app, 'package.json'),
  JSON.stringify({
    private: true,
    dependencies: { '@souzu/cli': tarball('cli') },
    overrides,
  }),
)
// A rebuild can keep the same version. Force npm to read the new tarballs.
rmSync(join(app, 'package-lock.json'), { force: true })
rmSync(join(app, 'node_modules', '@souzu'), { recursive: true, force: true })
if (install) run('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], app)
