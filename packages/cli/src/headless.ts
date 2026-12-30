import { readFile, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'

import { flushPendingComponentSync, startPendingComponentSync } from '@open-pencil/core/figma-api'
import { BUILTIN_IO_FORMATS, IORegistry } from '@open-pencil/core/io'
import {
  figThumbnailPageId,
  pendingFigPageOfNode,
  populateAllFigPages,
  populateFigPage
} from '@open-pencil/core/io/formats/fig'
import { headlessHTMLReader } from '@open-pencil/core/io/formats/html/import'
import { measureDocumentText, measureTextHeadlessly } from '@open-pencil/core/io/formats/raster'
import { computeAllLayouts, sizeAutoResizingText } from '@open-pencil/core/layout'
import { resolveFileTarget, writeFileAtomic } from '@open-pencil/core/node/fs'
import { prepareGraphFonts } from '@open-pencil/core/text'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { collectSceneMutation } from '@open-pencil/scene-graph/mutation-impact'

import type { RequestedPage } from '#cli/app/target'
import { installSystemFonts } from '#cli/fonts/system'
import { printError } from '#cli/format'
import { withFileTurn } from '#cli/headless/turns'

/** The document formats the CLI reads and writes, with HTML read by the HTML engine. */
export const CLI_IO_FORMATS = [...BUILTIN_IO_FORMATS, headlessHTMLReader]

/** The one registry every CLI command reads, writes, and exports documents through. */
export const cliIO = new IORegistry(CLI_IO_FORMATS)
const io = cliIO

/**
 * Reads a file a document names relative to itself, only from the document's folder: a path that
 * leaves it, through `..` or a link, reads nothing.
 */
function documentAssetReader(filePath: string) {
  return async (path: string): Promise<Uint8Array | null> => {
    const folder = await realpath(dirname(filePath))
    return readWithin(folder, resolve(folder, path))
  }
}

/** Whether `path` lies inside the folder `root`, which may be the filesystem root. */
function isInside(root: string, path: string): boolean {
  const rel = relative(root, path)
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** The file at `path`, when it really lies inside `root`; null otherwise. */
async function readWithin(root: string, path: string): Promise<Uint8Array | null> {
  const target = await realpath(path).catch(() => null)
  if (!target || !isInside(root, target)) return null
  return new Uint8Array(await readFile(target))
}

/**
 * Reads a document a document imports, such as a `.pen` library in a sibling folder, and the
 * files it names. Imports may leave the document's folder, but not the working directory, which a
 * repository's tooling runs from; a document outside the working directory imports only from its
 * own folder.
 */
function documentImportReader(filePath: string) {
  return async (path: string): Promise<Uint8Array | null> => {
    const folder = await realpath(dirname(filePath))
    const cwd = await realpath(process.cwd())
    const root = folder === cwd || isInside(cwd, folder) ? cwd : folder
    return readWithin(root, resolve(folder, path))
  }
}

/** `name` picks the format by its extension, for a file saved without one, as Git's merge files are. */
export async function loadDocument(filePath: string, name = filePath): Promise<SceneGraph> {
  installSystemFonts()
  const file = await readFile(filePath)
  const bytes = new Uint8Array(file.buffer, file.byteOffset, file.byteLength)
  // A format laid out as it is read places its layers by their text's size, which is measured
  // as an export draws it rather than estimated.
  if (io.findReader(name)?.laysOutOnRead) await measureTextHeadlessly()
  const { graph } = await io.readDocument({
    name,
    data: bytes,
    readAsset: documentAssetReader(filePath),
    readImport: documentImportReader(filePath)
  })
  graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph))
  return graph
}

/** `--write` and `--output` for commands that change a headless document. */
export const documentWriteOptions = {
  write: { type: 'boolean', alias: 'w', description: 'Write changes back to the input file' },
  output: { type: 'string', alias: 'o', description: 'Write to a different file', required: false }
} as const

/**
 * Save a headless document as `.fig`, with the thumbnail `export --format fig` renders. A command
 * that can save over the file it loaded saves through `editDocumentFile` instead.
 */
export async function writeFigDocument(
  graph: SceneGraph,
  filePath: string,
  beforeReplace?: () => Promise<void>
): Promise<void> {
  // The thumbnail draws the Cover page, which a script run on one page may not have loaded.
  const cover = figThumbnailPageId(graph.getPages())
  if (cover) await loadDocumentPage(graph, cover)
  const result = await io.writeDocument('fig', graph, { renderThumbnail: true })
  await writeFileAtomic(filePath, result.data, { symlink: 'follow', beforeReplace })
}

/**
 * Runs `edit`, which loads `input` and may save it to `output`, once, with the function it is
 * given. When both are one file, commands editing it take turns from load to save, so none writes
 * over what another saved. The save fails when it finds the file changed by a program that takes
 * no turns, or a link at `input` leading elsewhere by then; it looks just before it replaces the
 * file, which leaves a moment for a change it cannot see.
 */
export async function editDocumentFile<T>(
  input: string | undefined,
  output: string | undefined,
  edit: (save: (graph: SceneGraph) => Promise<void>) => Promise<T>
): Promise<T> {
  if (!input || !output) {
    return edit(async (graph) => {
      if (!output) throw new Error('There is no file to save to')
      await writeFigDocument(graph, output)
    })
  }
  const target = () => resolveFileTarget(resolve(input))
  const file = await target()
  if (file !== (await resolveFileTarget(resolve(output)))) {
    return edit((graph) => writeFigDocument(graph, output))
  }
  return withFileTurn(file, (requireUnchanged) =>
    edit((graph) =>
      writeFigDocument(graph, file, async () => {
        if ((await target()) !== file) {
          throw new Error(`${input} leads to another file by now; nothing was saved`)
        }
        await requireUnchanged()
      })
    )
  )
}

/** Loads a page not loaded yet with the fonts its text uses, as the editor prepares a page. */
export async function loadDocumentPage(graph: SceneGraph, pageId: string): Promise<void> {
  if (populateDocumentPage(graph, pageId)) await measureDocumentText(graph, [pageId])
}

export function populateDocumentPage(graph: SceneGraph, pageId: string): boolean {
  const changed = populateFigPage(graph, pageId)
  if (changed) graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph, pageId))
  return changed
}

export function populateWholeDocument(graph: SceneGraph): boolean {
  const changed = populateAllFigPages(graph)
  if (changed) graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph))
  return changed
}

/**
 * Loads the page holding the layer `nodeId`, which the archive finds by the layer's record, and
 * every page for a layer with no record of its own, such as one inside an instance.
 */
export async function populateNodePage(graph: SceneGraph, nodeId: string): Promise<void> {
  const pageId = await pendingFigPageOfNode(graph, nodeId)
  if (pageId) populateDocumentPage(graph, pageId)
  else if (!graph.getNode(nodeId)) populateWholeDocument(graph)
}

function findPage(graph: SceneGraph, page: RequestedPage) {
  return graph
    .getPages()
    .find((candidate) => ('id' in page ? candidate.id === page.id : candidate.name === page.name))
}

/** The page `--page` or `--page-id` names, or the first page without either. */
export function requirePage(graph: SceneGraph, requested?: RequestedPage) {
  const pages = graph.getPages()
  const page = requested ? findPage(graph, requested) : pages[0]
  if (!page) {
    const label = requested && ('id' in requested ? requested.id : requested.name)
    const available = pages
      .map((p) => `"${requested && 'id' in requested ? p.id : p.name}"`)
      .join(', ')
    printError(
      label
        ? `Page "${label}" not found. Available pages: ${available || 'none'}.`
        : 'Document has no pages.'
    )
    process.exit(1)
  }
  return page
}

/**
 * Runs `edit` on `graph`, then loads the fonts the text it touched needs and sizes that text again
 * in them. Text is sized as it is edited, before the fonts for new characters (Japanese in a
 * Latin-only web font, say) can load, so without this it would save the size and glyphs of a
 * stand-in.
 */
export async function editDocument<T>(graph: SceneGraph, edit: () => T | Promise<T>): Promise<T> {
  // Instances follow the components the edit changed, as the editor syncs them after an edit,
  // whether the edit goes through the Figma API, which records edits already, or the graph.
  startPendingComponentSync(graph)
  const { result, impact } = await collectSceneMutation(graph, async () => {
    const value = await edit()
    flushPendingComponentSync(graph)
    return value
  })
  const textIds = [...impact.changedNodeIds].filter((id) => graph.getNode(id)?.type === 'TEXT')
  if (textIds.length === 0) return result
  await prepareGraphFonts(graph, textIds)
  for (const id of textIds) sizeAutoResizingText(graph, id)
  return result
}
