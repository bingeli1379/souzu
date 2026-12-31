import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { git } from './git-client'

const TIMEOUT = { timeoutMs: 30_000 }

const pgidOf = (pid: number): string =>
  execFileSync('ps', ['-o', 'pgid=', '-p', String(pid)], { encoding: 'utf8' }).trim()

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// A repository with enough in it for a fetch to be cut off inside the pack, an empty clone to
// fetch into, and stand-ins for ssh: one answers, one stops halfway through the pack.
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'souzu-git-'))
  const remote = join(dir, 'remote')
  const run = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim()
  run('init', '-q', '-b', 'main', remote)
  const noise = Array.from({ length: 200_000 }, () => Math.random().toString(36)).join('\n')
  writeFileSync(join(remote, 'big'), noise)
  run('-C', remote, 'add', '.')
  run('-C', remote, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'v1')
  const clone = join(dir, 'clone.git')
  run('init', '-q', '--bare', clone)
  const pidFile = join(dir, 'ssh.pid')
  const script = (name: string, body: string): string => {
    const file = join(dir, name)
    // git first asks a command it does not know as ssh for its options, with -G.
    writeFileSync(
      file,
      `#!${process.execPath}\nif (process.argv[2] === '-G') process.exit()\n${body}`,
    )
    chmodSync(file, 0o755)
    return file
  }
  const answers = script(
    'ssh.cjs',
    `require('node:child_process').spawn('sh', ['-c', process.argv.at(-1)], { stdio: 'inherit' })
      .on('exit', (code) => process.exit(code))`,
  )
  const stalls = script(
    'stalled-ssh.cjs',
    `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid))
    const p = require('node:child_process').spawn('sh', ['-c', process.argv.at(-1)], { stdio: ['inherit', 'pipe', 'inherit'] })
    let n = 0
    p.stdout.on('data', (d) => { if (n < 100000) { n += d.length; process.stdout.write(d) } })
    setTimeout(() => process.exit(), 15000)`,
  )
  const fetch = ['--git-dir', clone, 'fetch', '-q', '--depth', '1', `ssh://host${remote}`, 'main']
  return { dir, remote, clone, pidFile, script, answers, stalls, fetch, run }
}

describe('git as the engine runs it', () => {
  it('answers with what git printed, and fails with its own fatal line in any language', async () => {
    const { remote, run, dir } = setup()
    expect(await git(['-C', remote, 'rev-parse', 'HEAD'], TIMEOUT)).toBe(
      run('-C', remote, 'rev-parse', 'HEAD'),
    )
    await expect(git(['-C', dir, 'fetch', join(dir, 'nowhere')], TIMEOUT)).rejects.toThrow(
      /not a git repository/,
    )
  })

  // ssh asks about an unknown host, or for a passphrase, on the terminal of its session, where
  // the person waiting on the page never sees it. A process group of its own is a session of its
  // own here, and that has no terminal.
  it('runs apart from the terminal the engine is in', async () => {
    const { dir, clone, script } = setup()
    const group = join(dir, 'group')
    const ssh = script(
      'group-ssh.cjs',
      `const pgid = require('node:child_process').execFileSync('ps', ['-o', 'pgid=', '-p', String(process.pid)])
      require('node:fs').writeFileSync(${JSON.stringify(group)}, pgid)
      process.exit(1)`,
    )
    await expect(
      git(['--git-dir', clone, 'fetch', 'ssh://host/x'], { ...TIMEOUT, sshCommand: ssh }),
    ).rejects.toThrow()
    expect(readFileSync(group, 'utf8').trim()).not.toBe(pgidOf(process.pid))
  })

  it('ends a fetch that stalls when its time is up, ssh too, leaving nothing in the way of the next', async () => {
    const { clone, fetch, stalls, answers, pidFile } = setup()
    const from = Date.now()
    await expect(git(fetch, { timeoutMs: 3000, sshCommand: stalls })).rejects.toThrow(
      'timed out after 3s',
    )
    expect(Date.now() - from).toBeLessThan(10_000)
    expect(alive(Number(readFileSync(pidFile, 'utf8')))).toBe(false)
    expect(existsSync(join(clone, 'shallow.lock'))).toBe(false)
    await git(fetch, { ...TIMEOUT, sshCommand: answers })
    expect(await git(['--git-dir', clone, 'rev-parse', 'FETCH_HEAD'], TIMEOUT)).toMatch(/^\w{40}$/)
  }, 30_000)

  it('is answered once its time is up even when what git started will not end', async () => {
    const { clone, script, dir } = setup()
    const ready = join(dir, 'ready')
    const ssh = script(
      'stubborn-ssh.cjs',
      `process.on('SIGTERM', () => {})
      require('node:fs').writeFileSync(${JSON.stringify(ready)}, String(process.pid))
      setTimeout(() => {}, 15000)`,
    )
    const from = Date.now()
    await expect(
      git(['--git-dir', clone, 'fetch', 'ssh://host/x'], { timeoutMs: 1000, sshCommand: ssh }),
    ).rejects.toThrow('timed out after 1s')
    expect(Date.now() - from).toBeLessThan(10_000)
    await expect.poll(() => alive(Number(readFileSync(ready, 'utf8')))).toBe(false)
  }, 30_000)

  it('does not outlive the engine that started it', async () => {
    const { clone, fetch, stalls, pidFile } = setup()
    const module = join(import.meta.dirname, 'git-client.ts')
    const engine = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const { git } = await import(${JSON.stringify(module)})
        git(${JSON.stringify(fetch)}, { timeoutMs: 60000, sshCommand: ${JSON.stringify(stalls)} }).catch(() => {})
        process.on('SIGTERM', () => process.exit(0))`,
      ],
      { stdio: 'ignore' },
    )
    // Inside the pack, where git holds the lock.
    await expect.poll(() => existsSync(join(clone, 'shallow.lock')), { timeout: 10_000 }).toBe(true)
    engine.kill('SIGTERM')
    await expect
      .poll(() => alive(Number(readFileSync(pidFile, 'utf8'))), { timeout: 5000 })
      .toBe(false)
    await expect.poll(() => existsSync(join(clone, 'shallow.lock'))).toBe(false)
  }, 30_000)
})
