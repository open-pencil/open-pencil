import { mkdir } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'

import { toUint8Array } from 'js-base64'

import { layerCode, type CodeFile } from '@open-pencil/core/io'
import { writeFileAtomic } from '@open-pencil/core/node/fs'
import type { ExportCodeResult } from '@open-pencil/core/tools'
import type { ComponentStyling } from '@open-pencil/dom-css/export'

import { requireFile, rpc } from '#cli/app/client'
import { appPageTargetRPCArgs, requestedPage, type PageCLIArgs } from '#cli/app/target'
import { ok, printError } from '#cli/format'
import { loadDocument, populateDocumentPage, populateNodePage, requirePage } from '#cli/headless'

/** The export formats that write layers as components, each to a folder of its files. */
export const COMPONENT_FORMATS = ['vue', 'react'] as const
export type ComponentFormat = (typeof COMPONENT_FORMATS)[number]

export function isComponentFormat(value: string): value is ComponentFormat {
  return COMPONENT_FORMATS.some((format) => format === value)
}

export interface ComponentExportArgs extends PageCLIArgs {
  file?: string
  output?: string
  node?: string
  /** `tailwind` styles the components with utilities rather than a stylesheet. */
  css: string
}

async function writeFiles(outputDir: string, files: readonly CodeFile[]) {
  for (const file of files) {
    const path = join(outputDir, file.path)
    await mkdir(dirname(path), { recursive: true })
    await writeFileAtomic(path, file.content)
  }
  console.log(ok(`Exported ${files.length} files to ${outputDir}`))
}

/** How each `--css` value styles generated components, for code and for Storybook. */
export const COMPONENT_CSS: Partial<Record<string, ComponentStyling>> = {
  inline: 'css',
  tailwind: 'tailwind',
  'tailwind-variants': 'tailwind-variants'
}

async function componentsFromApp(
  framework: ComponentFormat,
  styling: ComponentStyling,
  args: ComponentExportArgs
) {
  if (!args.node) {
    printError(`${framework} export from the app needs --node.`)
    process.exit(1)
  }
  const result = await rpc<ExportCodeResult>('tool', {
    ...(await appPageTargetRPCArgs(args)),
    name: 'export_code',
    args: { ids: [args.node], framework, styling }
  })
  if (!result.files) {
    printError(result.error ?? 'Nothing to export.')
    process.exit(1)
  }
  return result.files.map(({ path, content, encoding }) => ({
    path,
    content: encoding === 'base64' ? toUint8Array(content) : content
  }))
}

async function componentsFromFile(
  framework: ComponentFormat,
  styling: ComponentStyling,
  args: ComponentExportArgs
) {
  const file = requireFile(args.file)
  const graph = await loadDocument(file)
  let ids: string[]
  if (args.node) {
    await populateNodePage(graph, args.node)
    if (!graph.getNode(args.node)) {
      printError(`Node "${args.node}" not found.`)
      process.exit(1)
    }
    ids = [args.node]
  } else {
    const page = requirePage(graph, requestedPage(args))
    populateDocumentPage(graph, page.id)
    ids = page.childIds
  }
  return layerCode(graph, ids, { framework, styling })
}

/**
 * Writes layers as Vue or React components into a folder, as the Code panel generates them: the
 * node given, or each top-level layer of the page.
 */
export async function exportComponents(
  framework: ComponentFormat,
  args: ComponentExportArgs,
  fromApp: boolean
) {
  if (args.node && requestedPage(args)) {
    printError(`${args.page ? '--page' : '--page-id'} and --node cannot be used together.`)
    process.exit(1)
  }
  // Own keys only: an inherited one, such as `constructor`, is no styling.
  const styling = Object.hasOwn(COMPONENT_CSS, args.css) ? COMPONENT_CSS[args.css] : undefined
  if (!styling) {
    printError(
      `Invalid component CSS output "${args.css}". Use ${Object.keys(COMPONENT_CSS).join(', ')}.`
    )
    process.exit(1)
  }
  const files = fromApp
    ? await componentsFromApp(framework, styling, args)
    : await componentsFromFile(framework, styling, args)
  if (files.length === 0) {
    printError('Nothing to export.')
    process.exit(1)
  }
  const name = args.file ? basename(args.file, extname(args.file)) : 'export'
  await writeFiles(resolve(args.output ?? `${name}-${framework}`), files)
}
