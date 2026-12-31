import { spawn } from 'node:child_process'

// What git gets to remove its lock files and end its ssh, before it is killed.
const GRACE_MS = 5000

// The git commands going on now, each its own process group.
const running = new Set<number>()

const signal = (pid: number, name: NodeJS.Signals): void => {
  try {
    process.kill(-pid, name)
  } catch {
    // Already gone.
  }
}

// In groups of their own, they would outlive this process: a stalled fetch would keep its lock,
// and the next engine's fetches would fail on it.
const endAll = (): void => {
  for (const pid of running) signal(pid, 'SIGTERM')
}

export interface GitOptions {
  // Past this git is taken for stuck and ended, with everything it started.
  timeoutMs: number
  // How git reaches an ssh url, e.g. with one key; left out, as git is set up to.
  sshCommand?: string
}

// Runs git and answers with what it printed, trimmed; fails with git's own words.
export function git(args: string[], { timeoutMs, sshCommand }: GitOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn('git', args, {
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        // In English whatever the machine's language, for what it says to be found below.
        LC_ALL: 'C',
        ...(sshCommand === undefined ? {} : { GIT_SSH_COMMAND: sshCommand }),
      },
      // Away from the terminal the engine is in: ssh asks there about an unknown host or for a
      // passphrase, whatever GIT_TERMINAL_PROMPT says, and nobody looking at the board sees it.
      // Without one it fails instead. It also makes git and its ssh one group to end.
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const { pid } = proc
    if (pid !== undefined) {
      running.add(pid)
      if (!process.listeners('exit').includes(endAll)) process.on('exit', endAll)
    }
    let out = ''
    let err = ''
    proc.stdout.setEncoding('utf8').on('data', (d: string) => (out += d))
    proc.stderr.setEncoding('utf8').on('data', (d: string) => (err += d))
    let timedOut: Error | undefined
    let timer = setTimeout(() => {
      const late = new Error(`timed out after ${timeoutMs / 1000}s`)
      timedOut = late
      if (pid !== undefined) signal(pid, 'SIGTERM')
      timer = setTimeout(() => {
        if (pid !== undefined) signal(pid, 'SIGKILL')
        reject(late)
      }, GRACE_MS)
    }, timeoutMs)
    const over = (): void => {
      clearTimeout(timer)
      if (pid !== undefined) running.delete(pid)
    }
    proc.on('error', (e) => {
      over()
      reject(e)
    })
    // git has cleaned up after itself; whatever it started and left has had its time too.
    proc.on('exit', () => {
      if (timedOut !== undefined && pid !== undefined) signal(pid, 'SIGKILL')
    })
    proc.on('close', (code) => {
      over()
      if (code === 0) resolve(out.trim())
      else if (timedOut !== undefined) reject(timedOut)
      else {
        // git's own words are on its fatal or error line; the lines after only give advice,
        // e.g. "Please make sure you have the correct access rights".
        const lines = err.trim().split('\n')
        const said = lines.find((l) => /^(fatal|error): /.test(l))?.replace(/^\w+: /, '')
        reject(new Error(said ?? (lines.at(-1) || `git ${args[2] ?? ''} failed`)))
      }
    })
  })
}
