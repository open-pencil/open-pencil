import { CLI_ENTRY } from '#cli-tests/helpers/paths'

export interface CLIResult {
  stdout: string
  stderr: string
  exitCode: number
}

export interface CLIRunOptions {
  /** Text piped to the CLI's standard input. */
  stdin?: string
  /** Variables added to the test's own environment. */
  env?: Record<string, string>
  /** The directory the CLI runs in, which relative output paths land in. */
  cwd?: string
}

/**
 * Runs the CLI from source as a subprocess, with the Bun that runs the tests rather than whatever
 * `bun` a child's PATH resolves (version shims can differ or fail there), and returns its output
 * trimmed.
 */
export async function runCLI(args: string[], options: CLIRunOptions = {}): Promise<CLIResult> {
  const proc = Bun.spawn([process.execPath, CLI_ENTRY, ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: options.stdin === undefined ? undefined : Buffer.from(options.stdin),
    // Passed always: a child spawned without `env` gets the environment Bun started with, not
    // the variables the test preload sets. An empty `OPENPENCIL_FONT_DIRS` keeps the machine's
    // installed fonts out of the CLI wherever the tests run from; a test can still name folders.
    env: { ...process.env, OPENPENCIL_FONT_DIRS: '', ...options.env },
    cwd: options.cwd
  })
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text()
  ])
  return { stdout: stdout.trim(), stderr: stderr.trim(), exitCode: await proc.exited }
}
