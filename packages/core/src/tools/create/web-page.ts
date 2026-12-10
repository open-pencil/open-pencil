import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { besideContent } from '@open-pencil/scene-graph/coordinate'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { applyGraphTransfer, prepareGraphTransfer } from '@open-pencil/scene-graph/transfer'
import { readWebPage } from '@open-pencil/scene-graph/web-page'
import { minOf } from '@open-pencil/std/arrays'
import { errorMessage } from '@open-pencil/std/errors'

import { graphOf } from '#core/figma-api/graph'
import { prepareSlotInsertion } from '#core/figma-api/slots'
import { scriptSignal, waitOutsideScript } from '#core/figma-api/waits'
import { HTML_IMPORT_VIEWPORT } from '#core/io/formats/html/viewport'
import { parseWebAddress } from '#core/io/remote/address'
import { frameInsertionInput, insertionRefusal } from '#core/tools/create/parent'
import { defineTool, SLOW_TOOL_DEADLINE_MS, toolNumber } from '#core/tools/schema'

/** The narrowest and widest browser windows a page is laid out in, a small phone's to 8K's. */
const MIN_WINDOW_LENGTH = 240
const MAX_WINDOW_WIDTH = 7_680
const MAX_WINDOW_HEIGHT = 4_320

/** What `import_web_page` asks for: a page, and the browser window to lay it out in. */
export interface WebPageImportRequest {
  /** An `http:` or `https:` address. */
  url: string
  viewport: { width: number; height: number }
  /** The document the page goes into, so the import works with its editor and no other. */
  target: SceneGraph
  /** Aborts when the call is cancelled, which should stop the page loading. */
  signal?: AbortSignal
}

/**
 * What turns a web address into layers, such as the app, which reads the page and, on desktop,
 * runs its scripts first. Answers a graph of its own whose first page holds the page's window
 * frame, tagged with its address (`readWebPage`). Throws with words for the person when the
 * address cannot be read or holds no web page.
 */
export interface WebPageImporter {
  import(request: WebPageImportRequest): Promise<SceneGraph>
}

let importer: WebPageImporter | null = null

/** Sets what `import_web_page` reads pages with; `null` where pages cannot be read. */
export function setWebPageImporter(next: WebPageImporter | null): void {
  importer = next
}

function windowLength(description: string, max: number) {
  return toolNumber(
    v.pipe(
      v.number(),
      v.integer(),
      v.minValue(MIN_WINDOW_LENGTH),
      v.maxValue(max),
      v.description(`${description}, ${MIN_WINDOW_LENGTH} to ${max}`)
    )
  )
}

/** The layers on `source`'s first page, which are imported, and the pages they may draw on. */
interface ImportedContent {
  source: SceneGraph
  roots: SceneNode[]
  dependencyPageIds: string[]
}

function importedContent(source: SceneGraph): ImportedContent {
  const [page, ...otherPages] = source.getPages()
  return {
    source,
    roots: source.getChildren(page.id),
    dependencyPageIds: otherPages.map((other) => other.id)
  }
}

/** Copies the imported layers into `parentId`, their top-left corner at `topLeft`; their ids. */
function placeImportedPage(
  { source, roots, dependencyPageIds }: ImportedContent,
  graph: SceneGraph,
  parentId: string,
  topLeft: Vector,
  name: string | undefined
): string[] {
  const plan = prepareGraphTransfer({
    source,
    rootIds: roots.map((root) => root.id),
    dependencyPageIds,
    target: graph,
    parentId
  })
  const dx = topLeft.x - minOf(roots.map((root) => root.x))
  const dy = topLeft.y - minOf(roots.map((root) => root.y))
  const rootIds = new Set(plan.rootIds)
  for (const node of plan.nodes) {
    if (!rootIds.has(node.id)) continue
    node.props.x = (node.props.x ?? 0) + dx
    node.props.y = (node.props.y ?? 0) + dy
    if (name !== undefined && roots.length === 1) node.props.name = name
  }
  applyGraphTransfer(graph, plan)
  return plan.rootIds
}

export const importWebPage = defineTool({
  name: 'import_web_page',
  description:
    'Open a web page by its address and place it as editable layers: one frame as wide as the ' +
    'browser window and as tall as the page, with its text, images, and boxes where the page ' +
    'draws them, which keeps the address it came from. Without x and y it goes to the right of ' +
    'what the parent holds. Use it to start from or compare against a live site; it takes ' +
    'seconds, longer for pages built by their scripts.',
  execution: { kind: 'async', mutation: 'document', deadline: SLOW_TOOL_DEADLINE_MS },
  // A page's WebMCP gets document tools only; this one has the app load any address.
  exposure: { webmcp: false },
  capabilities: ['document:write', 'network:access'],
  input: v.strictObject({
    url: v.pipe(
      v.string(),
      v.regex(/\S/, 'The address is empty'),
      v.description('The page’s address, such as "https://example.com" or "example.com/pricing"')
    ),
    width: v.optional(
      windowLength(
        `Browser window width the page is laid out in (default ${HTML_IMPORT_VIEWPORT.width}; 390 for a phone, 768 for a tablet)`,
        MAX_WINDOW_WIDTH
      )
    ),
    height: v.optional(
      windowLength(
        `Browser window height, the part of the page shown before scrolling (default ${HTML_IMPORT_VIEWPORT.height})`,
        MAX_WINDOW_HEIGHT
      )
    ),
    ...frameInsertionInput('the page’s title')
  }),
  execute: async (figma, args) => {
    if (!importer) {
      return {
        error:
          'Importing web pages needs the OpenPencil app, which reads the page. ' +
          'Ask the user to open the page with File › Open from URL instead.'
      }
    }
    const url = parseWebAddress(args.url)
    if (!url) {
      return { error: `"${args.url}" is not a web address; pass one such as "https://example.com"` }
    }
    const graph = graphOf(figma)
    // Taken now, so a page asked for on one page of the document lands there.
    const parentId = args.parent_id ?? figma.currentPage.id
    const refusal = insertionRefusal(graph, parentId, 'import_web_page')
    if (refusal) return { error: refusal }
    const viewport = {
      width: args.width ?? HTML_IMPORT_VIEWPORT.width,
      height: args.height ?? HTML_IMPORT_VIEWPORT.height
    }

    const signal = scriptSignal(figma)
    let source: SceneGraph
    try {
      // The page loads outside the edit, so edits made meanwhile stay out of its undo step, and a
      // cancelled call stops waiting for it and tells the importer to stop.
      const pageImporter = importer
      source = await waitOutsideScript(figma, () =>
        pageImporter.import({ url: url.href, viewport, target: graph, signal })
      )
    } catch (error) {
      // A cancelled call rejects, as every wait of a cancelled script does.
      if (signal?.aborted) throw error
      return { error: `Could not import ${url.href}: ${errorMessage(error)}` }
    }
    // An empty page is refused before a slot's content is claimed for it.
    const content = importedContent(source)
    const nothing = { error: `${url.href} showed nothing OpenPencil can import.` }
    if (content.roots.length === 0) return nothing
    // The parent may have been removed or changed while the page loaded.
    const late = insertionRefusal(graph, parentId, 'import_web_page')
    if (late) return { error: late }
    prepareSlotInsertion(graph, parentId, 'import_web_page')
    const beside = besideContent(graph, parentId)
    const topLeft = { x: args.x ?? beside.x, y: args.y ?? beside.y }
    const [id] = placeImportedPage(content, graph, parentId, topLeft, args.name)
    const frame = id ? graph.getNode(id) : undefined
    if (!frame) return nothing
    return {
      id: frame.id,
      name: frame.name,
      url: readWebPage(frame)?.url ?? url.href,
      width: frame.width,
      height: frame.height
    }
  }
})
