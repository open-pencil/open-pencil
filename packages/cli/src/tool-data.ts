import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { pendingFigPageOfNode } from '@open-pencil/core/io/formats/fig'
import {
  createCanvasKitRasterCodec,
  headlessRenderNodes
} from '@open-pencil/core/io/formats/raster'
import { ALL_TOOLS } from '@open-pencil/core/tools'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { isRecord } from '@open-pencil/std/records'

import { isAppMode, requireFile, rpc } from '#cli/app/client'
import { appPageTargetRPCArgs, requestedPage, type PageCLIArgs } from '#cli/app/target'
import { printError } from '#cli/format'
import {
  editDocument,
  loadDocument,
  loadDocumentPage,
  measureDocumentText,
  measureTextHeadlessly,
  populateDocumentPage,
  populateWholeDocument,
  requirePage
} from '#cli/headless'

/**
 * A Figma API over a headless document, with CanvasKit raster export and pixel decoding, and
 * the renderer that measures text measuring geometry, booleans, and flatten too. A page not
 * loaded yet loads with its fonts when the script asks for it, as in Figma's dynamic-page mode.
 */
export async function createHeadlessFigma(graph: SceneGraph): Promise<FigmaAPI> {
  const figma = new FigmaAPI(graph, {
    loadPage: (id) => loadDocumentPage(graph, id),
    pageOfNode: (id) => pendingFigPageOfNode(graph, id)
  })
  const renderer = await measureTextHeadlessly()
  // The process's one renderer keeps paths by layer id, which another document's layers share.
  renderer.nodePaths.clear()
  renderer.invalidateAllPictures()
  figma.setRenderer(renderer)
  figma.exportImage = (nodeIds, options) =>
    headlessRenderNodes(graph, options.pageId ?? figma.currentPageId, nodeIds, options)
  figma.rasterCodec = createCanvasKitRasterCodec(await getCanvasKit())
  return figma
}

/**
 * Opens a document file for a script or a tool with every page loaded, or with only the page
 * `--page` or `--page-id` names, which then is the current page; the script loads the others as it
 * asks for them.
 */
export async function openHeadlessFigma(
  file: string,
  pageArgs: PageCLIArgs = {}
): Promise<{ graph: SceneGraph; figma: FigmaAPI }> {
  const requested = requestedPage(pageArgs)
  // Pages lay out as they load: with the measurer in place, text in fonts not loaded yet is
  // remembered, and `measureDocumentText` lays it out again in them.
  await measureTextHeadlessly()
  const graph = await loadDocument(file)
  const pageId = requested ? requirePage(graph, requested).id : undefined
  if (pageId) populateDocumentPage(graph, pageId)
  else populateWholeDocument(graph)
  await measureDocumentText(graph)
  const figma = await createHeadlessFigma(graph)
  if (pageId) figma.currentPage = figma.wrapNode(pageId)
  return { graph, figma }
}

/**
 * Run a Core tool against the running app, or headlessly against a document file, on the page
 * `--page` or `--page-id` names, which in a file is then the only page loaded. Headless runs
 * return the loaded graph so mutating commands can write it back.
 */
export async function runToolData(
  file: string | undefined,
  name: string,
  args: Record<string, unknown>,
  targetArgs: PageCLIArgs = {}
): Promise<{ result: unknown; graph: SceneGraph | null }> {
  if (isAppMode(file)) {
    const target = await appPageTargetRPCArgs(targetArgs)
    return { result: await rpc('tool', { ...target, name, args }), graph: null }
  }
  const tool = ALL_TOOLS.find((candidate) => candidate.name === name)
  if (!tool) throw new Error(`Unknown tool: ${name}`)
  const { graph, figma } = await openHeadlessFigma(requireFile(file), targetArgs)
  await tool.loadFonts(figma, args)
  return { result: await editDocument(graph, () => tool.execute(figma, args)), graph }
}

function isToolError(value: unknown): value is { error: string } {
  return isRecord(value) && typeof value.error === 'string'
}

/**
 * A Figma API over a document file for a tool that only reads: the page `--page` or `--page-id`
 * names, else the first, which a document opens on, is the current page and the only one loaded;
 * a layer the tool asks for on another page loads that page. Layers keep the sizes the file
 * gives them, so reading needs neither the renderer nor the document's fonts.
 */
async function openDocumentForReading(file: string, pageArgs: PageCLIArgs): Promise<FigmaAPI> {
  const graph = await loadDocument(file)
  const page = requirePage(graph, requestedPage(pageArgs))
  populateDocumentPage(graph, page.id)
  const figma = new FigmaAPI(graph, {
    loadPage: async (id) => {
      populateDocumentPage(graph, id)
    },
    pageOfNode: (id) => pendingFigPageOfNode(graph, id)
  })
  figma.currentPage = figma.wrapNode(page.id)
  return figma
}

async function readTool(
  file: string | undefined,
  name: string,
  args: Record<string, unknown>,
  targetArgs: PageCLIArgs
): Promise<unknown> {
  if (isAppMode(file)) {
    const target = await appPageTargetRPCArgs(targetArgs)
    return rpc('tool', { ...target, name, args })
  }
  const tool = ALL_TOOLS.find((candidate) => candidate.name === name)
  if (!tool || tool.mutates) throw new Error(`Unknown read tool: ${name}`)
  return tool.execute(await openDocumentForReading(requireFile(file), targetArgs), args)
}

/**
 * The result of a Core tool that reads the current page, in the running app or a document file,
 * as `R`, the result type the tool exports. A tool that reports an error ends the command with it.
 */
export async function loadToolResult<R>(
  file: string | undefined,
  name: string,
  args: Record<string, unknown>,
  targetArgs: PageCLIArgs = {}
): Promise<R> {
  const result = await readTool(file, name, args, targetArgs)
  if (isToolError(result)) {
    printError(result.error)
    process.exit(1)
  }
  return result as R
}
