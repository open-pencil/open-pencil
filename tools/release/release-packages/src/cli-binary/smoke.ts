#!/usr/bin/env bun
import { execFile } from 'node:child_process'
import { chmod, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { parseArgs, promisify } from 'node:util'

import { programPath, selectPlatforms } from './catalog'

/**
 * Runs a compiled CLI as someone who installed it would, in an empty folder and, for Linux, in a
 * bare container with no network, so a file the build did not embed fails here. It imports only
 * Node's own modules: the runners that run it install no packages.
 */

const COMMAND_TIMEOUT_MS = 120_000
/** A command that could not read one of its files says so and goes on with a worse result. */
const MISSING_FILE = /(?:Bundled|Stand-in) font load failed|HarfBuzz failed to load|ENOENT/

const PAGE = `<!doctype html><div class="flex p-8 bg-blue-500"><p class="text-4xl">Hello</p></div>`
const DIAGRAM = 'flowchart LR\n  A[Start] --> B{Choice}\n  B --> C[One]\n  B --> D[Two]\n'
/**
 * Measures text in a bundled font. Installed fonts win over bundled ones, so it is not Inter, which
 * a designer's machine may have in another version.
 */
const MEASURE = `
const fontName = { family: 'Noto Naskh Arabic', style: 'Regular' }
await figma.loadFontAsync(fontName)
const text = figma.createText()
text.fontName = fontName
text.fontSize = 100
text.characters = 'مرحبا'
const imported = figma.currentPage.findOne((node) => node.type === 'TEXT' && node !== text)
return { width: Math.round(text.width), characters: imported.characters, size: imported.fontSize }
`
const MEASURED = { width: 205, characters: 'Hello', size: 36 }

export interface SmokeOptions {
  program: string
  /** A container image to run a Linux program in, instead of this machine. */
  image?: string
}

const run = promisify(execFile)

/** Runs the program's commands in `folder`, failing on a non-zero exit or a missing file. */
function runner(folder: string, program: string, image: string | undefined) {
  return async (...args: string[]): Promise<string> => {
    const container = ['run', '--rm', '--network', 'none', '--platform', 'linux/amd64']
    container.push('--volume', `${folder}:/work`, '--workdir', '/work')
    const [command, ...prefix] = image
      ? ['docker', ...container, image, `/work/${program}`]
      : [join(folder, program)]
    const { stdout, stderr } = await run(command, [...prefix, ...args], {
      cwd: folder,
      timeout: COMMAND_TIMEOUT_MS
    })
    if (MISSING_FILE.test(stdout + stderr)) {
      throw new Error(`openpencil ${args[0]} is missing a file:\n${stdout}${stderr}`)
    }
    return stdout
  }
}

function expectEqual(what: string, actual: string, expected: string): void {
  if (actual !== expected) throw new Error(`${what}: expected ${expected}, got ${actual}`)
}

export async function smokeCLI({ program, image }: SmokeOptions): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), 'openpencil-smoke-'))
  try {
    const name = basename(program)
    await copyFile(program, join(folder, name))
    // Artifacts do not keep the mode that lets a program run.
    await chmod(join(folder, name), 0o755)
    await writeFile(join(folder, 'page.html'), PAGE)
    await writeFile(join(folder, 'diagram.mmd'), DIAGRAM)
    const openpencil = runner(folder, name, image)

    const version = (await openpencil('--version')).trim()
    if (!/^\d+\.\d+\.\d+/.test(version)) throw new Error(`--version printed "${version}"`)
    // The HTML engine, Tailwind's stylesheets, and the .fig writer.
    await openpencil(
      'import',
      'page.html',
      '--tailwind',
      'flex p-8 bg-blue-500 text-4xl',
      '-o',
      'page.fig'
    )
    // The .fig reader, HarfBuzz, and the bundled fonts.
    const measured: unknown = JSON.parse(
      await openpencil('eval', 'page.fig', '--json', '-c', MEASURE)
    )
    expectEqual('measured text', JSON.stringify(measured), JSON.stringify(MEASURED))
    // Taffy and CanvasKit, then ELK's worker.
    for (const [source, output] of [
      ['page.fig', 'page.png'],
      ['diagram.mmd', 'diagram.png']
    ]) {
      await openpencil('export', source, '-f', 'png', '-o', output)
      const signature = (await readFile(join(folder, output))).subarray(1, 4).toString('latin1')
      expectEqual(`${output}'s format`, signature, 'PNG')
    }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      outdir: { type: 'string', default: '.cli-programs' },
      platforms: { type: 'string', default: 'all' }
    }
  })
  for (const platform of selectPlatforms(values.platforms)) {
    const program = resolve(values.outdir, programPath(platform))
    await smokeCLI({ program, image: platform.image || undefined })
    console.log(`The ${platform.name} program runs`)
  }
}
