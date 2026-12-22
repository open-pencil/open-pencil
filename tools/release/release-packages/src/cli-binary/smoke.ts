#!/usr/bin/env bun
import { execFile } from 'node:child_process'
import { chmod, copyFile, cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { parseArgs, promisify } from 'node:util'

import { CLI_PROGRAMS_FOLDER, programPath, selectPlatforms } from './catalog'

/**
 * Runs a compiled CLI as someone who installed it would, in a folder holding only the program and
 * `smoke-files`, and, for Linux, in a bare container with no network, so a command that needs a file
 * the build did not embed fails here. It imports only Node's own modules: the runners that run it
 * install no packages.
 */

const COMMAND_TIMEOUT_MS = 120_000
const SMOKE_FILES = join(import.meta.dirname, 'smoke-files')

export interface SmokeOptions {
  program: string
  /** A container image to run a Linux program in, instead of this machine. */
  image?: string
}

const run = promisify(execFile)

/** Commands that between them load every engine and stylesheet the CLI embeds. */
const COMMANDS = [
  ['--version'],
  ['import', 'page.html', '--tailwind', 'flex p-8 bg-blue-500 text-4xl', '-o', 'page.fig'],
  ['export', 'page.fig', '-f', 'png', '-o', 'page.png'],
  ['export', 'diagram.mmd', '-f', 'png', '-o', 'diagram.png']
]

/** Fails when a command does, with what it printed, or when the page's bundled font is not available. */
export async function smokeCLI({ program, image }: SmokeOptions): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), 'openpencil-smoke-'))
  try {
    const name = basename(program)
    await cp(SMOKE_FILES, folder, { recursive: true })
    await copyFile(program, join(folder, name))
    // Artifacts do not keep the mode that lets a program run.
    await chmod(join(folder, name), 0o755)
    const container = ['run', '--rm', '--network', 'none', '--platform', 'linux/amd64']
    container.push('--volume', `${folder}:/work`, '--workdir', '/work')
    const [command, ...prefix] = image
      ? ['docker', ...container, image, `/work/${name}`]
      : [join(folder, name)]
    const openpencil = (args: string[]) =>
      run(command, [...prefix, ...args], { cwd: folder, timeout: COMMAND_TIMEOUT_MS })
    for (const args of COMMANDS) await openpencil(args)
    // Reports on fonts without downloading any.
    const fonts = await openpencil(['fonts', 'page.fig', '--json'])
    const report: unknown = JSON.parse(fonts.stdout)
    const faces: unknown =
      typeof report === 'object' && report ? Reflect.get(report, 'faces') : null
    // Not an installed copy of the font, which a runner may have.
    const bundled = (face: unknown) =>
      typeof face === 'object' && face !== null && Reflect.get(face, 'source') === 'bundled'
    if (!Array.isArray(faces) || faces.length === 0 || !faces.every(bundled)) {
      throw new Error(`The page's bundled font is missing:\n${fonts.stdout}`)
    }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      outdir: { type: 'string', default: CLI_PROGRAMS_FOLDER },
      platforms: { type: 'string', default: 'all' },
      // Prints the platforms, each with its runner, for a workflow's matrix, and runs nothing.
      matrix: { type: 'boolean', default: false }
    }
  })
  const platforms = selectPlatforms(values.platforms)
  if (values.matrix) {
    console.log(JSON.stringify(platforms.map(({ name, runner }) => ({ name, runner }))))
    process.exit(0)
  }
  for (const platform of platforms) {
    const program = resolve(values.outdir, programPath(platform))
    await smokeCLI({ program, image: platform.image || undefined })
    console.log(`The ${platform.name} program runs`)
  }
}
