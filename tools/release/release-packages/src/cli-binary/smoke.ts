#!/usr/bin/env bun
import { execFile } from 'node:child_process'
import {
  access,
  chmod,
  constants,
  copyFile,
  cp,
  mkdtemp,
  readdir,
  readFile,
  rm
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs, promisify } from 'node:util'

import {
  CLI_PROGRAMS_FOLDER,
  programFile,
  programPath,
  selectPlatforms,
  type CLIPlatform
} from './catalog'

/**
 * Runs a compiled CLI as someone who installed it would, in a folder holding only the program and
 * `smoke-files`, and, for Linux, in a bare container with no network, so a command that needs a file
 * the build did not embed fails here. It imports only Node's and Bun's own modules: the runners
 * that run it install no packages.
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

/** A platform's npm tarballs in `directory`: npm packs `@open-pencil/cli-<name>` as `open-pencil-cli-<name>-<version>.tgz`. */
async function platformTarballs(platform: CLIPlatform, directory: string): Promise<string[]> {
  const name = new RegExp(`^open-pencil-cli-${platform.name}-\\d`)
  return (await readdir(directory)).filter((file) => name.test(file))
}

/**
 * Unpacks a platform's npm tarball from `directory`, as `pack` names it, and returns its program,
 * so a release runs the bytes it publishes. Fails when the tarball lacks the program or its
 * notices, or, off Windows, ships the program without the mode that lets it run: the package has
 * no `bin` for npm to mark.
 */
export async function unpackProgram(
  platform: CLIPlatform,
  directory: string,
  into: string
): Promise<string> {
  const tarballs = await platformTarballs(platform, directory)
  if (tarballs.length !== 1) {
    throw new Error(
      `Expected one ${platform.name} tarball in ${directory}; found ${tarballs.length}`
    )
  }
  const archive = new Bun.Archive(await readFile(join(directory, tarballs[0])))
  await archive.extract(into)
  const program = join(into, 'package', programFile(platform))
  for (const file of [program, join(dirname(program), 'THIRD-PARTY-NOTICES.md')]) {
    await access(file).catch(() => {
      throw new Error(`${tarballs[0]} lacks ${file.slice(into.length + 1)}`)
    })
  }
  if (!platform.name.startsWith('windows')) {
    await access(program, constants.X_OK).catch(() => {
      throw new Error(`${tarballs[0]} ships its program without the mode that lets it run`)
    })
  }
  return program
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      outdir: { type: 'string', default: CLI_PROGRAMS_FOLDER },
      platforms: { type: 'string', default: 'all' },
      // A folder of packed npm tarballs to run the programs from, instead of `outdir`; empty for none.
      tarballs: { type: 'string' },
      // Prints the platforms, each with its runner, for a workflow's matrix, and runs nothing. With
      // `tarballs`, only those packed: a rebuilt tag from before the platform packages has none,
      // and `pack` refuses a package it declares without its program.
      matrix: { type: 'boolean', default: false }
    }
  })
  const selected = selectPlatforms(values.platforms)
  if (values.matrix) {
    const packed = await Promise.all(
      selected.map(async (platform) =>
        values.tarballs
          ? (await platformTarballs(platform, resolve(values.tarballs))).length > 0
          : true
      )
    )
    const platforms = selected.filter((_, index) => packed[index])
    console.log(JSON.stringify(platforms.map(({ name, runner }) => ({ name, runner }))))
    process.exit(0)
  }
  // Every platform asked for runs, so a missing tarball fails in `unpackProgram`.
  for (const platform of selected) {
    const unpacked = values.tarballs ? await mkdtemp(join(tmpdir(), 'openpencil-tarball-')) : null
    try {
      const program =
        values.tarballs && unpacked
          ? await unpackProgram(platform, resolve(values.tarballs), unpacked)
          : resolve(values.outdir, programPath(platform))
      await smokeCLI({ program, image: platform.image || undefined })
    } finally {
      if (unpacked) await rm(unpacked, { recursive: true, force: true })
    }
    console.log(`The ${platform.name} program runs`)
  }
}
