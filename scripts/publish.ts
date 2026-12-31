// Publishes the version in packages/*/package.json (docs/release.md): builds, packs every
// published package, and runs npm publish on each in dependency order, the CLI last. A
// package already on the registry at this version is skipped, so a run cut short is picked up
// by running it again. It then builds the container for amd64 and arm64 and pushes it, unless
// --no-image. Last, the tag gets a GitHub release carrying its CHANGELOG section (D175).
// --dry-run packs and asks npm to check each tarball without publishing it, and builds no
// image and no release.
//
// A pushed v* tag runs it in .github/workflows/release.yml (D188): npm signs it in through
// GitHub's OIDC identity (trusted publishing), so nothing asks. In your own terminal npm asks
// for the login and each publish in the browser, and a shell without a terminal gets EOTP
// (D166). Usage: node scripts/publish.ts [--no-image] [--dry-run]
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Runtime dependencies before what depends on them; the CLI pulls in the rest, so it goes last.
const PACKAGES = [
  'core',
  'testkit',
  'store-rows',
  'rest-client',
  'git-client',
  'server',
  'sqlite',
  'jira-cloud',
  'claude-cli',
  'codex-cli',
  'fake-runner',
  'auth-builtin',
  'auth-http',
  'postgres',
  'mysql',
  'mssql',
  'mongodb',
  'github',
  'gitlab',
  'cli',
]
const IMAGE = 'ghcr.io/bingeli1379/souzu'
const REPO = 'bingeli1379/souzu'
// What goes into the tarballs and the image: it has to be what the release tag says.
const SHIPPED = ['packages', 'Dockerfile', 'docker', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']

const root = resolve(import.meta.dirname, '..')
const dryRun = process.argv.includes('--dry-run')
const withImage = !process.argv.includes('--no-image') && !dryRun
// In the release workflow npm and ghcr are signed in already, and a login prompt would hang it.
const inCi = process.env['GITHUB_ACTIONS'] === 'true'

const read = (cmd: string, args: string[]): string =>
  execFileSync(cmd, args, { cwd: root, encoding: 'utf8' }).trim()
// Hands the terminal over, so npm can open the browser and wait for it.
const run = (cmd: string, args: string[], cwd = root): void => {
  const done = spawnSync(cmd, args, { cwd, stdio: 'inherit' })
  if (done.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`)
}
const manifest = (pkg: string): { name: string; version: string } =>
  JSON.parse(readFileSync(join(root, 'packages', pkg, 'package.json'), 'utf8'))

// Every package ships at one version (D147).
const version = manifest('cli').version
const odd = PACKAGES.filter((pkg) => manifest(pkg).version !== version)
if (odd.length > 0) throw new Error(`not at ${version}: ${odd.join(', ')}`)
const tag = `v${version}`
// A prerelease goes to its own dist-tag, so `npm i` without one keeps the last release (D147).
const distTag = /-([a-z]+)/.exec(version)?.[1] ?? 'latest'

if (spawnSync('git', ['rev-parse', '--verify', '--quiet', tag], { cwd: root }).status !== 0)
  throw new Error(`there is no tag ${tag}: run the release first`)
const drift = read('git', ['status', '--porcelain', '--', ...SHIPPED])
const moved = read('git', ['diff', '--name-only', tag, '--', ...SHIPPED])
if (drift !== '' || moved !== '')
  throw new Error(`what ships differs from ${tag}:\n${[drift, moved].filter(Boolean).join('\n')}`)

const published = (name: string): boolean =>
  spawnSync('npm', ['view', `${name}@${version}`, 'version'], {
    encoding: 'utf8',
  }).stdout.trim() === version

// npm answers an expired login with 404 on publish, as if the package did not exist, so sign
// in first. Like docker below: a login that still works asks nothing.
if (!dryRun && !inCi && spawnSync('npm', ['whoami'], { stdio: 'ignore' }).status !== 0)
  run('npm', ['login'])

console.log(`publishing ${version} as ${distTag}`)
run('pnpm', ['build'])
const out = mkdtempSync(join(tmpdir(), `souzu-${version}-`))
for (const pkg of PACKAGES) {
  const { name } = manifest(pkg)
  if (published(name)) {
    console.log(`${name}@${version} is already on the registry`)
    continue
  }
  const tarball = join(out, `souzu-${pkg}-${version}.tgz`)
  run('pnpm', ['pack', '--out', tarball], join(root, 'packages', pkg))
  run('npm', [
    'publish',
    tarball,
    '--access',
    'public',
    '--tag',
    distTag,
    ...(dryRun ? ['--dry-run'] : []),
  ])
}
// npm pinned latest to the first beta and will not drop it (D166). Until a release takes it,
// latest follows each beta, so `npm i` without a tag gets the newest one (D174). Run again,
// it moves only what still points elsewhere.
if (!dryRun && distTag !== 'latest') {
  for (const pkg of PACKAGES) {
    const { name } = manifest(pkg)
    const latest = read('npm', ['view', name, 'dist-tags.latest'])
    if (latest === version || !latest.includes('-')) continue
    run('npm', ['dist-tag', 'add', `${name}@${version}`, 'latest'])
  }
}

console.log(
  dryRun
    ? `dry run: every tarball at ${version} passed npm's checks, nothing was published`
    : `npm: every package at ${version}; check with npm view @souzu/cli dist-tags`,
)

if (withImage) {
  // Signed in before, docker reads the stored login and asks nothing; otherwise it asks here
  // for the user and a classic token with write:packages, which never goes into this file.
  if (!inCi) run('docker', ['login', 'ghcr.io'])
  run('docker', [
    'buildx',
    'build',
    '--platform',
    'linux/amd64,linux/arm64',
    '-t',
    `${IMAGE}:${version}`,
    '-t',
    `${IMAGE}:${distTag}`,
    '--push',
    '.',
  ])
  console.log(`image: ${IMAGE}:${version} and :${distTag}`)
}

if (!dryRun) {
  // gh may be signed in to several accounts with the active one unable to push here, so ask
  // for the owner's token; without it, gh uses whichever account is active.
  const owner = spawnSync('gh', ['auth', 'token', '--user', REPO.split('/')[0]!], {
    encoding: 'utf8',
  })
  const env = owner.status === 0 ? { ...process.env, GH_TOKEN: owner.stdout.trim() } : process.env
  const exists = spawnSync('gh', ['release', 'view', tag, '--repo', REPO], { env, stdio: 'ignore' })
  if (exists.status === 0) console.log(`github: ${tag} already has a release`)
  else {
    const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
    const section = changelog.split(/^## /m).find((s) => s.startsWith(`[${version}]`))
    if (section === undefined) throw new Error(`CHANGELOG.md has no section for ${version}`)
    // A Latest release whose tag has no prerelease part, e.g. v1.0.0.
    const latest = spawnSync('gh', ['api', `repos/${REPO}/releases/latest`, '--jq', '.tag_name'], {
      env,
      encoding: 'utf8',
    })
    const hasStable = latest.status === 0 && !latest.stdout.includes('-')
    const notes = join(out, 'release-notes.md')
    writeFileSync(notes, section.slice(section.indexOf('\n') + 1).trim() + '\n')
    const done = spawnSync(
      'gh',
      [
        'release',
        'create',
        tag,
        '--repo',
        REPO,
        '--verify-tag',
        '--title',
        tag,
        '--notes-file',
        notes,
        // Like npm's latest (D174): until a release exists, the newest beta is the Latest one,
        // since GitHub shows only a Latest release on the repo page.
        ...(distTag !== 'latest' && hasStable ? ['--prerelease'] : ['--latest']),
      ],
      { env, stdio: 'inherit' },
    )
    if (done.status !== 0) throw new Error(`gh release create ${tag} failed`)
    console.log(`github: released ${tag}`)
  }
}
