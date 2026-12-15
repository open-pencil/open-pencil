import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'

import { defineComarkPlugin, parseMarkdown, type ComarkPlugin } from 'comark'
import type { ElementNode, MarkdownDocument, Node } from 'comark/core'
import { renderMarkdown } from 'comark/render'
import { visit } from 'comark/utils'
import { omit } from 'es-toolkit'
import * as v from 'valibot'

import {
  elementProps,
  readSpecBundle,
  resolveSpecElements,
  SPEC_CLASSES,
  SPEC_ELEMENTS,
  specBundle,
  specSyntax,
  type SpecBundle
} from '@open-pencil/comark'
import type { FigmaAPI } from '@open-pencil/core/figma-api'
import { ALL_TOOLS } from '@open-pencil/core/tools'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { cliIO, editDocument } from '#cli/headless'
import { openHeadlessFigma } from '#cli/tool-data'

/**
 * A document the Markdown names: the path of a `.fig`, `.pen`, or any other file OpenPencil
 * opens, from `root`, and where the page's visitors fetch it, for a `::canvas` of it.
 */
export type OpenPencilDocument = string | { path: string; url?: string }

export interface OpenPencilComarkOptions {
  /** The documents the Markdown names with `doc`, by that name. */
  documents: Record<string, OpenPencilDocument>
  /** The folder the paths are read from; the working directory by default. */
  root?: string
}

/** The element a whole spec of a document is written as: `::spec{doc="design" name="Checkout"}`. */
const SPEC_ELEMENT = 'spec'
/** The element a live canvas of a document is written as: `::canvas{doc="design" node="Card"}`. */
const CANVAS_ELEMENT = 'canvas'
/**
 * The element a `::canvas` becomes, with the document's `src` and the `node` to frame, for the
 * page to draw with `DocumentCanvas` from `@open-pencil/vue/canvas`.
 */
export const OPEN_PENCIL_CANVAS = 'open-pencil-canvas'
const CANVAS_HEIGHT = 400
const DOC_ATTRIBUTE = 'doc'

/** What `create_spec` answers once it has drawn a spec. */
const createdSpecSchema = v.object({ id: v.string() })
/** `::spec{name}`: the spec's layer name or ID. */
const specAttributesSchema = v.object({ name: v.fallback(v.string(), '') })
/** `::canvas{node height}`: the layer to frame, and the canvas's height in pixels. */
const canvasAttributesSchema = v.object({
  node: v.fallback(v.optional(v.string()), undefined),
  height: v.fallback(
    v.pipe(v.unknown(), v.transform(Number), v.number(), v.finite(), v.minValue(1)),
    CANVAS_HEIGHT
  )
})

interface OpenedDocument {
  graph: SceneGraph
  figma: FigmaAPI
}

function isElement(node: Node): node is ElementNode {
  return Array.isArray(node) && typeof node[0] === 'string'
}

function docOf(node: Node): string | undefined {
  if (!isElement(node)) return undefined
  const doc = node[1][DOC_ATTRIBUTE]
  return typeof doc === 'string' ? doc : undefined
}

/** The elements of `document` that name a document, by its name. */
function referencesByDocument(document: MarkdownDocument): Map<string, ElementNode[]> {
  const tags = new Set<string>([...Object.values(SPEC_ELEMENTS), SPEC_ELEMENT, CANVAS_ELEMENT])
  const found = new Map<string, ElementNode[]>()
  visit(
    document,
    (node) => isElement(node) && tags.has(node[0]) && docOf(node) !== undefined,
    (node) => {
      const doc = docOf(node)
      if (doc && isElement(node)) found.set(doc, [...(found.get(doc) ?? []), node])
    }
  )
  return found
}

/** CanvasKit's renderer is the process's one, so documents are opened and drawn one at a time. */
let queue: Promise<unknown> = Promise.resolve()
function serially<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work)
  queue = run.catch(() => undefined)
  return run
}

/** A spec's bundle, as `openpencil export --format spec` writes it. */
async function bundleOf(graph: SceneGraph, specId: string): Promise<SpecBundle> {
  const result = await cliIO.exportContent('spec', {
    graph,
    target: { scope: 'node', nodeId: specId }
  })
  const text = typeof result.data === 'string' ? result.data : new TextDecoder().decode(result.data)
  const read = readSpecBundle(text)
  if (!read.ok) throw new Error(`The spec bundle could not be read: ${read.error}`)
  return read.bundle
}

const createSpecTool = ALL_TOOLS.find((tool) => tool.name === 'create_spec')

/**
 * The bundle of what `references` show from `opened`: each drawn in a scratch spec, as the
 * editor draws it in a spec of the document, which is removed once it is read.
 */
async function referencesBundle(
  opened: OpenedDocument,
  references: readonly ElementNode[]
): Promise<SpecBundle> {
  if (!createSpecTool) throw new Error('The create_spec tool is missing')
  const written = (node: ElementNode): ElementNode =>
    [node[0], omit(node[1], [DOC_ATTRIBUTE]), ...node.slice(2)] as ElementNode
  const tokens = references.filter((node) => node[0] === SPEC_ELEMENTS.token)
  const blocks = references.filter((node) => node[0] !== SPEC_ELEMENTS.token)
  const nodes: Node[] = [
    ...(tokens.length > 0
      ? [['p', {}, ...tokens.flatMap((node) => [written(node), ' '])] as ElementNode]
      : []),
    ...blocks.map(written)
  ]
  const markdown = await renderMarkdown({ nodes, frontmatter: {}, meta: {} })
  const created = await editDocument(opened.graph, () =>
    createSpecTool.execute(opened.figma, { markdown, x: 0, y: -100_000 })
  )
  const drawn = v.safeParse(createdSpecSchema, created)
  if (!drawn.success)
    throw new Error(`The references could not be drawn: ${JSON.stringify(created)}`)
  const { id } = drawn.output
  try {
    return await bundleOf(opened.graph, id)
  } finally {
    opened.graph.deleteNode(id)
  }
}

function findSpec(graph: SceneGraph, name: string): string | undefined {
  for (const node of graph.getAllNodes())
    if (node.type === 'SPEC' && (node.name === name || node.id === name)) return node.id
  return undefined
}

/** `::spec{doc name}` as the spec's own Markdown, its components resolved from its bundle. */
async function inlineSpecs(
  document: MarkdownDocument,
  opened: OpenedDocument,
  doc: string,
  specs: readonly ElementNode[]
): Promise<void> {
  const shown = new Map<ElementNode, Node>()
  for (const node of specs) {
    const { name } = v.parse(specAttributesSchema, node[1])
    const specId = findSpec(opened.graph, name)
    if (!specId) {
      shown.set(node, ['code', { class: SPEC_CLASSES.missing }, name])
      continue
    }
    const bundle = await bundleOf(opened.graph, specId)
    const tree = await parseMarkdown(bundle.markdown, { plugins: specBundle(bundle) })
    shown.set(node, ['div', { class: SPEC_CLASSES.spec, 'data-spec': name }, ...tree.nodes])
  }
  visit(
    document,
    (node) => isElement(node) && shown.has(node) && docOf(node) === doc,
    (node) => (isElement(node) ? shown.get(node) : undefined)
  )
}

/**
 * The Comark plugins that render OpenPencil documents in Markdown: a spec's syntax, and each
 * `::instance`, `:token`, `::tokens`, or `::spec` that names a document with `doc` drawn from it
 * when the Markdown is parsed, as an image, a value, a table, or the spec, which any Comark
 * renderer shows. A `::canvas` becomes an `open-pencil-canvas` element for a live canvas. Parse
 * in Node, at build time or on a server: the documents open with OpenPencil's engine, and a
 * document is read again only once its file changes.
 *
 * ```md
 * ::instance{doc="design" component="Button" Variant="Primary"}
 * ::
 * ```
 */
export function openPencil(options: OpenPencilComarkOptions): ComarkPlugin[] {
  const root = options.root ?? process.cwd()
  const opened = new Map<string, { mtime: number; document: Promise<OpenedDocument> }>()

  function documentNamed(name: string): { path: string; url?: string } {
    const named = Object.hasOwn(options.documents, name) ? options.documents[name] : undefined
    if (named === undefined) {
      const known = Object.keys(options.documents).join(', ') || 'none'
      throw new Error(`No document is named "${name}"; the documents are: ${known}`)
    }
    return typeof named === 'string' ? { path: named } : named
  }

  /** `::canvas` as the element a page draws a live canvas for. */
  function canvasOf(node: ElementNode, doc: string): ElementNode {
    const { url } = documentNamed(doc)
    if (!url) throw new Error(`A ::canvas of "${doc}" needs the document's url in the options`)
    const { node: frame, height } = v.parse(canvasAttributesSchema, node[1])
    return [
      OPEN_PENCIL_CANVAS,
      {
        class: SPEC_CLASSES.canvas,
        src: url,
        ...(frame === undefined ? {} : { node: frame }),
        style: `height:${height}px`
      }
    ]
  }

  async function open(name: string): Promise<OpenedDocument> {
    const path = resolve(root, documentNamed(name).path)
    const { mtimeMs } = await stat(path)
    const cached = opened.get(path)
    if (cached?.mtime === mtimeMs) return cached.document
    const document = openHeadlessFigma(path)
    opened.set(path, { mtime: mtimeMs, document })
    // A read that failed is tried again on the next parse, not remembered.
    document.catch(() => {
      if (opened.get(path)?.document === document) opened.delete(path)
    })
    return document
  }

  const documents = defineComarkPlugin(() => ({
    name: 'open-pencil-documents',
    post: async (state) => {
      const references = referencesByDocument(state.tree)
      for (const [doc, found] of references) {
        const canvases = new Set(found.filter((node) => node[0] === CANVAS_ELEMENT))
        if (canvases.size > 0)
          visit(
            state.tree,
            (node) => isElement(node) && canvases.has(node),
            (node) => (isElement(node) ? canvasOf(node, doc) : undefined)
          )
        const nodes = found.filter((node) => !canvases.has(node))
        if (nodes.length === 0) continue
        await serially(async () => {
          const document = await open(doc)
          const specs = nodes.filter((node) => node[0] === SPEC_ELEMENT)
          const others = nodes.filter((node) => node[0] !== SPEC_ELEMENT)
          await inlineSpecs(state.tree, document, doc, specs)
          if (others.length === 0) return
          const bundle = await referencesBundle(document, others)
          resolveSpecElements(state.tree, bundle, {
            where: (node) => docOf(node) === doc,
            props: (node) => omit(elementProps(node), [DOC_ATTRIBUTE])
          })
        })
      }
    }
  }))
  return [...specSyntax(), documents()]
}
