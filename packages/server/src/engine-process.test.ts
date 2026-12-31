import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import {
  engineOn,
  releasePidFile,
  runningPid,
  startDetached,
  statusCommand,
  writePidFile,
} from './engine-process'

const home = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'souzu-process-'))
  process.env['SOUZU_DATA_DIR'] = dir
  return dir
}
// A pid that existed and is gone: a process that already exited.
const deadPid = (): number => spawnSync(process.execPath, ['-e', '']).pid

describe('the engine pid file', () => {
  afterEach(() => {
    delete process.env['SOUZU_DATA_DIR']
  })

  it('finds the engine that wrote it and releases only its own', () => {
    const dir = home()
    writePidFile(dir)
    expect(runningPid(dir)).toBe(process.pid)
    expect(statusCommand(undefined)).toBe(0)

    writeFileSync(join(dir, 'souzu.pid'), `${deadPid()}\n`)
    releasePidFile(dir)
    expect(existsSync(join(dir, 'souzu.pid'))).toBe(true)
  })

  it('takes a file left by a crashed engine as not running', () => {
    const dir = home()
    writeFileSync(join(dir, 'souzu.pid'), `${deadPid()}\n`)
    expect(runningPid(dir)).toBeUndefined()
    expect(statusCommand(undefined)).toBe(3)
  })

  it('refuses a second background start on the same data dir', async () => {
    const dir = home()
    writePidFile(dir)
    await expect(startDetached(undefined, ['-e', ''])).rejects.toThrow(
      `already running on ${dir} (pid ${process.pid})`,
    )
  })

  it('prints what the engine said when it dies while starting', async () => {
    const dir = home()
    // Not all ASCII: what it said is found by bytes, not by characters.
    writeFileSync(join(dir, 'souzu.log'), 'an earlier run: 先前那一次\n')
    await expect(
      startDetached(undefined, ['-e', 'console.error("no tracker"); process.exit(1)']),
    ).rejects.toThrow(/^souzu exited \(1\) while starting:\nno tracker$/)
    expect(readFileSync(join(dir, 'souzu.log'), 'utf8')).toBe(
      'an earlier run: 先前那一次\nno tracker\n',
    )
  })
})

describe('engineOn', () => {
  it('knows the engine that wrote the file from a program given its pid since', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'souzu-pid-'))
    const other = spawn('sleep', ['60'], { stdio: 'ignore' })
    const file = join(dir, 'souzu.pid')
    try {
      writeFileSync(file, `${other.pid}\n`)
      expect(await engineOn(dir)).toBe(other.pid)
      // Written before that program started, as by an engine killed before the machine restarted.
      const before = new Date(Date.now() - 3_600_000)
      utimesSync(file, before, before)
      expect(await engineOn(dir)).toBeUndefined()
      writeFileSync(file, `${process.pid}\n`)
      expect(await engineOn(dir)).toBeUndefined()
    } finally {
      other.kill('SIGKILL')
    }
  })
})
