import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'

import { compile } from '@tailwindcss/node'
import { Scanner } from '@tailwindcss/oxide'

import { setPageBackgrounds } from '@open-pencil/core/figma-api'
import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { readHTMLDocument } from '@open-pencil/core/io/formats/html/import'
import { measureDocumentText, measureTextHeadlessly } from '@open-pencil/core/io/formats/raster'
import { ensureLibraryAssetKeys } from '@open-pencil/core/library'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { setDocumentThumbnail } from '@open-pencil/scene-graph/thumbnail'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'

import {
  MODE_PREFIX,
  PAGE_PREFIX,
  THUMBNAIL_PREFIX,
  type KitAbout,
  type KitDefinition,
  type KitSources,
  type RenderReply,
  type RenderRequest
} from './kit'
import { kitTheme } from './theme'

export type { KitDefinition } from './kit'

/**
 * Renders the kit's page from its own components as a browser shows it once mounted, in a worker
 * whose realm holds the browser's globals and ends with the render.
 */
export async function renderKitPage(
  kit: KitDefinition,
  sources: KitSources,
  about: KitAbout
): Promise<string> {
  const worker = new Worker(new URL(`${kit.renderer ?? 'react'}/worker.ts`, import.meta.url))
  try {
    const reply = await new Promise<RenderReply>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<RenderReply>) => resolve(event.data)
      worker.onerror = (event) => reject(new Error(event.message))
      // A worker takes no target origin; an empty transfer list is its second argument.
      const request: RenderRequest = {
        page: kit.page,
        sources,
        about,
        instances: kit.instances
      }
      worker.postMessage(request, { transfer: [] })
    })
    if ('error' in reply) throw new Error(`Could not render ${kit.name}: ${reply.error}`)
    return reply.html
  } finally {
    worker.terminate()
  }
}

/**
 * A drawn page is a still: every component as it rests, not the first frame of how it enters, as
 * an open dialog fades in from transparent.
 */
const STILL = '*, ::before, ::after { animation: none !important; transition: none !important; }'

/**
 * The kit's stylesheet compiled for the classes it uses, as Tailwind builds it for a site: the
 * candidates in the files its sources name (its own folder unless it says otherwise, with any
 * `@source`) and in the page module, and those the rendered page holds. Markup escapes quotes,
 * so a class such as `[&_svg:not([class*='size-'])]:size-4` is read from the source it is in.
 */
export async function compileKitStylesheet(
  kit: KitDefinition,
  sources: KitSources,
  html: string
): Promise<string> {
  const stylesheet = await Bun.file(sources.stylesheet).text()
  const base = dirname(sources.stylesheet)
  const compiler = await compile(`${stylesheet}\n${kit.css ?? ''}\n${STILL}`, {
    base,
    // The kit is built once, so nothing watches the files the stylesheet reads.
    onDependency: () => undefined,
    shouldRewriteUrls: true
  })
  const root = compiler.root === 'none' ? [] : [compiler.root ?? { base, pattern: '**/*' }]
  const scanner = new Scanner({
    sources: [...root, ...compiler.sources, { base: dirname(kit.page), pattern: '**/*' }].map(
      (source) => ({ negated: false, ...source })
    )
  })
  const candidates = new Set([
    ...scanner.scan(),
    ...scanner.scanFiles([{ content: html, extension: 'html' }])
  ])
  return compiler.build([...candidates])
}

/**
 * Draws the kit: its page rendered from its installed sources, styled in each of its modes, and
 * imported with components. The page is named after what installed them.
 */
export async function buildKitGraph(kit: KitDefinition): Promise<SceneGraph> {
  const sources = await kit.sources()
  const theme = kitTheme(await Bun.file(sources.stylesheet).text())
  const about: KitAbout = {
    installer: sources.installer,
    docs: sources.docs,
    license: kit.license,
    credits: kit.credits,
    theme
  }
  const html = await renderKitPage(kit, sources, about)
  const cssText = await compileKitStylesheet(kit, sources, html)
  const graph = await readMeasuredHTML(html, {
    cssText,
    // The stylesheet's URLs, such as its fonts', are relative to it.
    baseURL: pathToFileURL(`${dirname(sources.stylesheet)}/`).href,
    components: true,
    variables: { collection: kit.name, modes: kit.modes }
  })
  showModes(graph, kit.name)
  splitPages(graph)
  if (kit.pageBackground) colorPages(graph, kit.name, kit.pageBackground)
  // Keys from the components' names, so a library published from the kit keeps each one's
  // identity from one build to the next, as instances of it update by them.
  ensureLibraryAssetKeys(graph)
  return graph
}

/**
 * Reads a kit's page with its text measured in its fonts, as the editor draws it, rather than
 * estimated, so the file keeps the sizes it is drawn at.
 */
export async function readMeasuredHTML(
  html: string,
  options: Parameters<typeof readHTMLDocument>[1]
): Promise<SceneGraph> {
  await measureTextHeadlessly()
  const { graph } = await readHTMLDocument(html, options)
  await measureDocumentText(graph)
  return graph
}

/**
 * Makes each layer the page marked as shown in a mode of the kit's variables show it, and names
 * it after the mode. Its layers are bound to the variables, so they draw as the mode does.
 */
function showModes(graph: SceneGraph, collectionName: string): void {
  const collection = [...graph.variableCollections.values()].find(
    ({ name }) => name === collectionName
  )
  if (!collection) return
  const shown: string[] = []
  for (const node of graph.getAllNodes()) {
    if (!node.name.startsWith(MODE_PREFIX)) continue
    const name = node.name.slice(MODE_PREFIX.length)
    const mode = collection.modes.find((each) => each.name === name)
    if (!mode) throw new Error(`The kit has no mode ${name}`)
    graph.updateNode(node.id, {
      name,
      variableModes: { ...node.variableModes, [collection.id]: mode.modeId }
    })
    shown.push(node.id)
  }
  // The layers keep the values they were imported with until their bindings resolve again.
  reconcileVariableBindings(graph, { subtrees: shown })
}

/**
 * Gives every page the background the kit's color variable `name` holds in its collection's
 * default mode, as the kit's own pages are drawn on.
 */
function colorPages(graph: SceneGraph, collectionName: string, name: string): void {
  const collection = [...graph.variableCollections.values()].find(
    (each) => each.name === collectionName
  )
  const variable = [...graph.variables.values()].find(
    (each) => each.collectionId === collection?.id && each.name === name
  )
  // A collection resolves in its default mode, its first, which the pages show.
  const value = variable ? graph.resolveColorVariable(variable.id) : undefined
  if (!value) throw new Error(`The kit has no color variable ${name}`)
  const { a, ...color } = value
  for (const page of graph.getPages()) {
    setPageBackgrounds(graph, page, [
      { type: 'SOLID', color: { ...color, a: 1 }, opacity: a, visible: true, blendMode: 'NORMAL' }
    ])
  }
}

/** Whether a layer draws nothing: a frame with no paint of its own, holding only such frames. */
function drawsNothing(graph: SceneGraph, node: SceneNode): boolean {
  return (
    node.type === 'FRAME' &&
    node.fills.length === 0 &&
    node.strokes.length === 0 &&
    node.effects.length === 0 &&
    graph.getChildren(node.id).every((child) => drawsNothing(graph, child))
  )
}

/**
 * Moves each layer the page marked as a page of its own onto a page of that name, in the order
 * the page drew them, and the layer it marked as the thumbnail beside what its page holds, chosen
 * as the document's thumbnail. Removes the page they were imported on once what is left of it
 * draws nothing, as the frames that held them; a page with anything else on it stays.
 */
function splitPages(graph: SceneGraph): void {
  const [imported] = graph.getPages()
  const marked = graph
    .flattenTree(imported.id)
    .map(({ node }) => node)
    .filter((node) => node.name.startsWith(PAGE_PREFIX))
  for (const node of marked) {
    const page = graph.addPage(node.name.slice(PAGE_PREFIX.length))
    graph.reparentNode(node.id, page.id)
    graph.updateNode(node.id, { x: 0, y: 0, name: page.name })
  }
  const thumbnail = graph
    .flattenTree(imported.id)
    .find(({ node }) => node.name.startsWith(THUMBNAIL_PREFIX))?.node
  if (thumbnail) placeThumbnail(graph, thumbnail)
  const left = graph.getChildren(imported.id)
  if (marked.length > 0 && left.every((node) => drawsNothing(graph, node)))
    graph.deleteNode(imported.id)
}

/** The room between the thumbnail and what its page holds. */
const THUMBNAIL_GAP = 160

/** Moves the thumbnail to the right of what its page holds and makes it the document's thumbnail. */
function placeThumbnail(graph: SceneGraph, node: SceneNode): void {
  const name = node.name.slice(THUMBNAIL_PREFIX.length)
  const page = graph.getPages().find((each) => each.name === name)
  if (!page) throw new Error(`The kit has no page ${name} for its thumbnail`)
  let right = 0
  for (const child of graph.getChildren(page.id)) right = Math.max(right, child.x + child.width)
  graph.reparentNode(node.id, page.id)
  graph.updateNode(node.id, { x: right + THUMBNAIL_GAP, y: 0, name: 'Thumbnail' })
  setDocumentThumbnail(graph, node.id)
}

/**
 * `graph` as a `.fig` file with its thumbnail drawn, as the editor saves one: the app's file
 * lists show the preview the file carries.
 */
export function exportKit(graph: SceneGraph): Promise<Uint8Array> {
  return exportFigFile(graph, { renderHeadlessThumbnail: true })
}

/** The kit as a `.fig` file, as the gallery publishes it. */
export async function buildKit(kit: KitDefinition): Promise<Uint8Array> {
  return exportKit(await buildKitGraph(kit))
}
