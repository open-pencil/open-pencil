import type * as FontoxpathModule from 'fontoxpath'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { lineHeightPixels, textLengthPixels } from '@open-pencil/scene-graph/text'

const NODE_TYPES = {
  ELEMENT_NODE: 1,
  ATTRIBUTE_NODE: 2,
  TEXT_NODE: 3,
  DOCUMENT_NODE: 9
}

const QUERYABLE_ATTRS = [
  'id',
  'name',
  'width',
  'height',
  'x',
  'y',
  'visible',
  'opacity',
  'cornerRadius',
  'fontSize',
  'fontFamily',
  'fontWeight',
  'textDirection',
  'layoutMode',
  'layoutDirection',
  'itemSpacing',
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'strokeWeight',
  'rotation',
  'skew',
  'locked',
  'blendMode',
  'text',
  'lineHeight',
  'letterSpacing'
]

const QUERYABLE_ATTR_NAMES = new Set(QUERYABLE_ATTRS)
const NAME_BUCKET_PREFIX = 'name-'
/** Marks the layers this module wraps; XPath maps cannot carry a symbol key. */
const XPATH_NODE: unique symbol = Symbol('XPathNode')

interface XPathDocument {
  nodeType: number
  nodeName: string
  documentElement: XPathNode | null
  _children?: XPathNode[]
}

interface XPathAttr {
  nodeType: number
  nodeName: string
  name: string
  localName: string
  namespaceURI: null
  prefix: null
  value: string
  ownerElement: XPathNode
}

interface XPathNode {
  [XPATH_NODE]: true
  nodeType: number
  nodeName: string
  localName: string
  namespaceURI: null
  prefix: null
  _sceneNode: SceneNode
  _siblingIndex: number
  _attrs?: XPathAttr[]
  _attrsByName?: Map<string, XPathAttr | null>
  _parent?: XPathNode | XPathDocument | null
  _children?: XPathNode[]
}

function wrapNode(
  node: SceneNode,
  parent?: XPathNode | XPathDocument,
  siblingIndex = 0
): XPathNode {
  const wrapped: XPathNode = {
    nodeType: NODE_TYPES.ELEMENT_NODE,
    nodeName: node.type,
    localName: node.type,
    namespaceURI: null,
    prefix: null,
    [XPATH_NODE]: true,
    _sceneNode: node,
    _parent: parent,
    _siblingIndex: siblingIndex
  }
  return wrapped
}

function createDocument(rootNode: SceneNode): XPathDocument {
  const doc: XPathDocument = {
    nodeType: NODE_TYPES.DOCUMENT_NODE,
    nodeName: '#document',
    documentElement: null
  }
  const root = wrapNode(rootNode, doc)
  doc.documentElement = root
  doc._children = [root]
  return doc
}

/** An attribute's value; text lengths compare in pixels, as `fontSize` does. */
function attrValue(node: SceneNode, name: string): unknown {
  if (name === 'lineHeight') return lineHeightPixels(node.lineHeight, node.fontSize)
  if (name === 'letterSpacing') return textLengthPixels(node.letterSpacing, node.fontSize)
  return Reflect.get(node, name)
}

function createAttr(wrapped: XPathNode, attrName: string): XPathAttr | null {
  const node = wrapped._sceneNode
  if (!QUERYABLE_ATTR_NAMES.has(attrName) || !(attrName in node)) return null
  const value = attrValue(node, attrName)
  if (value === undefined || value === null || typeof value === 'symbol') return null
  const stringValue =
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
      ? String(value)
      : JSON.stringify(value)
  return {
    nodeType: NODE_TYPES.ATTRIBUTE_NODE,
    nodeName: attrName,
    name: attrName,
    localName: attrName,
    namespaceURI: null,
    prefix: null,
    value: stringValue,
    ownerElement: wrapped
  }
}

/** One attribute, built on first use so a predicate does not build all of them. */
function getAttr(wrapped: XPathNode, attrName: string): XPathAttr | null {
  const attrs = (wrapped._attrsByName ??= new Map())
  let attr = attrs.get(attrName)
  if (attr === undefined) {
    attr = createAttr(wrapped, attrName)
    attrs.set(attrName, attr)
  }
  return attr
}

/**
 * The element's attributes. fontoxpath passes a `name-<attribute>` bucket when
 * it tests one attribute, as `@name` does, so only that one is built.
 */
function getAttrs(wrapped: XPathNode, bucket?: string | null): XPathAttr[] {
  if (bucket?.startsWith(NAME_BUCKET_PREFIX)) {
    const attr = getAttr(wrapped, bucket.slice(NAME_BUCKET_PREFIX.length))
    return attr ? [attr] : []
  }
  if (wrapped._attrs) return wrapped._attrs

  const attrs: XPathAttr[] = []
  for (const attrName of QUERYABLE_ATTRS) {
    const attr = getAttr(wrapped, attrName)
    if (attr) attrs.push(attr)
  }
  wrapped._attrs = attrs
  return attrs
}

function getChildren(graph: SceneGraph, wrapped: XPathNode): XPathNode[] {
  if (wrapped._children) return wrapped._children

  const { childIds } = wrapped._sceneNode
  if (childIds.length === 0) return []

  const children: XPathNode[] = []
  for (const id of childIds) {
    const child = graph.getNode(id)
    if (child) children.push(wrapNode(child, wrapped, children.length))
  }
  wrapped._children = children
  return children
}

function isXPathNode(value: unknown): value is XPathNode {
  return typeof value === 'object' && value !== null && XPATH_NODE in value
}

function isDocument(node: unknown): node is XPathDocument {
  return (node as XPathDocument).nodeType === NODE_TYPES.DOCUMENT_NODE
}

function siblingNode(node: XPathNode | XPathDocument, offset: -1 | 1): XPathNode | null {
  if (isDocument(node)) return null
  return node._parent?._children?.[node._siblingIndex + offset] ?? null
}

function createDomFacade(graph: SceneGraph) {
  return {
    getAllAttributes(node: XPathNode | XPathDocument, bucket?: string | null): XPathAttr[] {
      if (isDocument(node)) return []
      return getAttrs(node, bucket)
    },

    getAttribute(node: XPathNode | XPathDocument, attributeName: string): string | null {
      if (isDocument(node)) return null
      const sceneNode = node._sceneNode
      if (attributeName in sceneNode) {
        const value = Reflect.get(sceneNode, attributeName)
        if (value === undefined || value === null || typeof value === 'symbol') return null
        return typeof value === 'object'
          ? JSON.stringify(value)
          : String(value as string | number | boolean)
      }
      return null
    },

    getChildNodes(node: XPathNode | XPathDocument): XPathNode[] {
      if (isDocument(node)) return node._children ?? []
      return getChildren(graph, node)
    },

    getData(node: XPathAttr): string {
      return node.value
    },

    getFirstChild(node: XPathNode | XPathDocument): XPathNode | null {
      if (isDocument(node)) return node.documentElement
      const children = getChildren(graph, node)
      return children[0] ?? null
    },

    getLastChild(node: XPathNode | XPathDocument): XPathNode | null {
      if (isDocument(node)) return node.documentElement
      const children = getChildren(graph, node)
      return children[children.length - 1] ?? null
    },

    getNextSibling(node: XPathNode | XPathDocument): XPathNode | null {
      return siblingNode(node, 1)
    },

    getParentNode(node: XPathNode | XPathDocument): XPathNode | XPathDocument | null {
      if (isDocument(node)) return null
      return node._parent ?? null
    },

    getPreviousSibling(node: XPathNode | XPathDocument): XPathNode | null {
      return siblingNode(node, -1)
    }
  }
}

type Fontoxpath = typeof FontoxpathModule

// fontoxpath is CommonJS. Bundlers and Bun hand its exports out as named
// exports, but Node's ESM loader exposes them only on `default`.
async function loadFontoxpath(): Promise<Fontoxpath> {
  const mod: Partial<Fontoxpath> & { default?: Fontoxpath } = await import('fontoxpath')
  if (mod.evaluateXPathToAsyncIterator && mod.evaluateXPathToBoolean) return mod as Fontoxpath
  if (mod.default) return mod.default
  throw new Error('fontoxpath exports not found')
}

export interface XPathQueryOptions {
  limit?: number
  /** The name of the page to search; `pageId` takes precedence. */
  page?: string
  /** The ID of the page to search. */
  pageId?: string
}

export async function queryByXPath(
  graph: SceneGraph,
  selector: string,
  options: XPathQueryOptions = {}
): Promise<SceneNode[]> {
  const { limit = 1000 } = options
  const pages = graph.getPages()
  let targetPages = pages
  if (options.pageId) targetPages = pages.filter((p) => p.id === options.pageId)
  else if (options.page) targetPages = pages.filter((p) => p.name === options.page)

  if (targetPages.length === 0) return []

  const { evaluateXPathToAsyncIterator } = await loadFontoxpath()
  const domFacade = createDomFacade(graph) as FontoxpathModule.IDomFacade
  const results: SceneNode[] = []

  for (const page of targetPages) {
    // Evaluation is lazy and stops at the limit. The first result is still
    // read and type-checked, so a zero limit rejects what any limit would.
    const nodes = evaluateXPathToAsyncIterator(selector, createDocument(page), domFacade)
    for await (const node of nodes) {
      if (!isXPathNode(node)) {
        throw new Error(`Expected XPath ${selector} to resolve to a sequence of Nodes.`)
      }
      if (results.length >= limit) break
      const sceneNode = node._sceneNode
      if (sceneNode.type === 'CANVAS') continue
      results.push(sceneNode)
      // Asking for one more would evaluate the rest of the page to find none.
      if (results.length >= limit) break
    }
    if (results.length >= limit) break
  }

  return results
}

/**
 * Build an XPath selector that uniquely identifies a node in its page.
 *
 * Strategy: walk from the node up to the page root, building path segments.
 * Each segment uses the node type as the element name. If the name is
 * unique among siblings of the same type, use `[@name='...']`.
 * Otherwise fall back to a positional predicate `[n]`.
 */
export function nodeToXPath(graph: SceneGraph, nodeId: string): string | null {
  const node = graph.getNode(nodeId)
  if (!node) return null

  const segments: string[] = []
  let current = node

  for (;;) {
    if (current.type === 'CANVAS') break
    const parentId: string | null = current.parentId
    const parent: SceneNode | undefined = parentId ? graph.getNode(parentId) : undefined

    segments.unshift(buildSegment(graph, current, parent))
    if (!parent || parent.type === 'CANVAS') break
    current = parent
  }

  return segments.length > 0 ? '//' + segments.join('/') : null
}

function buildSegment(graph: SceneGraph, node: SceneNode, parent: SceneNode | undefined): string {
  const tag = node.type
  const escaped = escapeXPathName(node.name)

  if (!parent) return `${tag}[@name=${escaped}]`

  const siblings = parent.childIds
    .map((id) => graph.getNode(id))
    .filter((n): n is SceneNode => n?.type === tag)

  const sameNameCount = siblings.filter((s) => s.name === node.name).length
  if (sameNameCount <= 1) return `${tag}[@name=${escaped}]`

  const index = siblings.findIndex((s) => s.id === node.id) + 1
  return `${tag}[${index}]`
}

function escapeXPathName(s: string): string {
  if (!s.includes("'")) return `'${s}'`
  if (!s.includes('"')) return `"${s}"`
  const parts = s.split("'").map((p) => `'${p}'`)
  return `concat(${parts.join(', "\'", ')})`
}

export async function matchByXPath(
  graph: SceneGraph,
  selector: string,
  node: SceneNode
): Promise<boolean> {
  const { evaluateXPathToBoolean } = await loadFontoxpath()
  const domFacade = createDomFacade(graph) as FontoxpathModule.IDomFacade
  const wrapped = wrapNode(node)
  try {
    return evaluateXPathToBoolean(`self::*[${selector}]`, wrapped, domFacade)
  } catch {
    return false
  }
}
