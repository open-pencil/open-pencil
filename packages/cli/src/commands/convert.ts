import { mkdir, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'

import { defineCommand } from 'citty'

import { measureDocumentText } from '@open-pencil/core/io/formats/raster'
import { layoutAuthoredNodes } from '@open-pencil/core/layout'

import { requireFile } from '#cli/app/client'
import { FONT_POLICIES, reportFontStatus } from '#cli/commands/export/font-policy'
import { ok, printError } from '#cli/format'
import { cliIO as io, loadDocument, populateWholeDocument, writeFigDocument } from '#cli/headless'

function writableFormatIds(): string[] {
  return io.listWritableFormats().map((format) => format.id)
}

function defaultOutput(file: string, format: string): string {
  const base = basename(file, extname(file))
  return resolve(`${base}.${format.toLowerCase()}`)
}

/**
 * The output path when its name ends in one of the format's extensions, else the error naming
 * the path to use: a `.fig` archive written as `design.pen` would not open as `.pen`.
 */
function checkedOutput(path: string, format: string): { output: string } | { error: string } {
  const output = resolve(path)
  const extensions = io.getFormat(format)?.extensions ?? [format]
  const name = basename(output).toLowerCase()
  if (extensions.some((extension) => name.endsWith(`.${extension}`))) return { output }
  const corrected = join(dirname(output), `${basename(output, extname(output))}.${extensions[0]}`)
  return { error: `A ${format} document cannot be written to "${path}"; use "${corrected}".` }
}

export default defineCommand({
  meta: { name: 'convert', description: 'Convert a document to another writable format' },
  args: {
    file: {
      type: 'positional',
      description: 'Input document file path',
      required: true
    },
    output: {
      type: 'string',
      alias: 'o',
      description: 'Output file path (default: <name>.<format>)',
      required: false
    },
    format: {
      type: 'string',
      alias: 'f',
      description: 'Output format: fig (default: fig)',
      default: 'fig'
    },
    'font-policy': {
      type: 'string',
      description:
        'When a font of the document is missing: warn, strict (fail without writing), or allow (default: warn)',
      default: 'warn'
    }
  },
  async run({ args }) {
    const format = args.format.toLowerCase()
    const writableFormats = writableFormatIds()
    if (!writableFormats.includes(format)) {
      printError(`Invalid format "${args.format}". Use ${writableFormats.join(', ')}.`)
      process.exit(1)
    }

    if (!FONT_POLICIES.has(args['font-policy'])) {
      printError(`Invalid font policy "${args['font-policy']}". Use warn, strict, or allow.`)
      process.exit(1)
    }

    const checked = args.output ? checkedOutput(args.output, format) : null
    if (checked && 'error' in checked) {
      printError(checked.error)
      process.exit(1)
    }

    const file = requireFile(args.file)
    const graph = await loadDocument(file)
    populateWholeDocument(graph)
    // A format that stores layout intent, such as .pen, was laid out as it was read, with its
    // text estimated. The output keeps those sizes, so lay it out again with its text measured
    // in its own fonts, as the app and raster export draw it.
    if (io.findReader(file)?.laysOutOnRead) {
      reportFontStatus(await measureDocumentText(graph), args['font-policy'])
      layoutAuthoredNodes(
        graph,
        graph.getPages(true).map((page) => page.id)
      )
    }
    const output = checked?.output ?? defaultOutput(file, format)
    await mkdir(dirname(output), { recursive: true })
    if (format === 'fig') await writeFigDocument(graph, output)
    else await writeFile(output, (await io.writeDocument(format, graph)).data as Uint8Array)
    console.log(ok(`Converted ${file} → ${output}`))
  }
})
