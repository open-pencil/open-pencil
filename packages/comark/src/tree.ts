import { defineComarkPlugin, type ComarkPlugin } from 'comark'
import type { ElementNode, MarkdownDocument, Node } from 'comark/core'
import attributes from 'comark/plugins/attributes'
import components from 'comark/plugins/components'
import taskList from 'comark/plugins/task-list'
import { resolveAttributes, visit } from 'comark/utils'
import { isValid, toUint8Array } from 'js-base64'

import type { SpecBundle, SpecBundleValue } from './schema'

/** Class names the rendered parts take, for a page's own styles. */
export const SPEC_CLASSES = {
  spec: 'op-spec',
  token: 'op-spec-token',
  swatch: 'op-spec-swatch',
  table: 'op-spec-tokens',
  instance: 'op-spec-instance',
  canvas: 'op-spec-canvas',
  missing: 'op-spec-missing'
} as const

/** The elements a spec's components are written as. */
export const SPEC_ELEMENTS = { token: 'token', tokens: 'tokens', instance: 'instance' } as const

const NO_RENDER_DATA = { frontmatter: {}, meta: {}, data: {}, props: {} }

/**
 * An element's props as Comark resolves its attributes, JSON values parsed: what an `::instance`
 * block passes to the component it draws, and what keys its image in a bundle.
 */
export function elementProps(node: ElementNode): Record<string, unknown> {
  return resolveAttributes(node[1], NO_RENDER_DATA, { parseJson: true })
}

/**
 * The key an `::instance` block's image is kept by: its props, as Comark resolves its attributes,
 * in a stable order, so the editor that draws it and the page that shows it name it the same way.
 */
export function instanceKey(props: Record<string, unknown>): string {
  const sorted = Object.keys(props)
    .filter((key) => props[key] !== undefined)
    .sort()
    .map((key) => [key, props[key]])
  return JSON.stringify(sorted)
}

const PNG_DATA_URL = 'data:image/png;base64,'
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** A PNG `data:` URL's size in pixels, read from its header; null for any other image. */
export function pngSize(src: string): { width: number; height: number } | null {
  if (!src.startsWith(PNG_DATA_URL)) return null
  // The signature and the IHDR chunk's width and height are the first 24 bytes: 32 characters.
  const head = src.slice(PNG_DATA_URL.length, PNG_DATA_URL.length + 32)
  if (!isValid(head)) return null
  const bytes = toUint8Array(head)
  if (bytes.length < 24 || PNG_SIGNATURE.some((byte, index) => bytes[index] !== byte)) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

function isElement(node: Node): node is ElementNode {
  return Array.isArray(node) && typeof node[0] === 'string'
}

function attribute(node: ElementNode, name: string): string {
  const value = node[1][name]
  return typeof value === 'string' ? value : ''
}

function missing(name: string): ElementNode {
  return ['code', { class: SPEC_CLASSES.missing }, name]
}

function swatch(color: string): ElementNode {
  return [
    'span',
    {
      class: SPEC_CLASSES.swatch,
      style: `display:inline-block;width:0.8em;height:0.8em;border-radius:0.2em;vertical-align:-0.05em;margin-inline-end:0.25em;background:${color}`,
      'aria-hidden': 'true'
    }
  ]
}

function value(shown: SpecBundleValue): Node[] {
  return [...(shown.color ? [swatch(shown.color)] : []), ['span', {}, shown.text]]
}

/** The element a spec component of `bundle` renders as; the node itself for any other. */
function resolved(
  node: ElementNode,
  bundle: SpecBundle,
  props: (node: ElementNode) => Record<string, unknown>
): ElementNode {
  const [tag] = node
  if (tag === SPEC_ELEMENTS.token) {
    const name = attribute(node, 'name')
    if (!Object.hasOwn(bundle.tokens, name)) return missing(name)
    return [
      'span',
      { class: SPEC_CLASSES.token, 'data-token': name },
      ...value(bundle.tokens[name])
    ]
  }
  if (tag === SPEC_ELEMENTS.tokens) {
    const collection = attribute(node, 'collection')
    if (!Object.hasOwn(bundle.tables, collection)) return missing(collection)
    const table = bundle.tables[collection]
    return [
      'table',
      { class: SPEC_CLASSES.table },
      [
        'thead',
        {},
        ['tr', {}, ...[table.name, ...table.modes].map((title): Node => ['th', {}, title])]
      ],
      [
        'tbody',
        {},
        ...table.rows.map((row): Node => [
          'tr',
          {},
          ['td', {}, row.name],
          ...row.values.map((cell): Node => ['td', {}, ...value(cell)])
        ])
      ]
    ]
  }
  const shown = props(node)
  const named = shown.component ?? shown.of ?? shown.componentId
  const label = typeof named === 'string' ? named : ''
  const src = bundle.instances[instanceKey(shown)]
  if (!src) return missing(label)
  // Drawn at twice its size: shown at half its pixels, its own size, and sharp on dense screens.
  const size = pngSize(src)
  const shownSize = size ? { width: size.width / 2, height: size.height / 2 } : {}
  return ['img', { class: SPEC_CLASSES.instance, src, ...shownSize, alt: label }]
}

export interface ResolveSpecOptions {
  /** Which elements to resolve; by default every token, table and instance. */
  where?: (node: ElementNode) => boolean
  /** The props an instance's image is keyed by; by default all of the element's. */
  props?: (node: ElementNode) => Record<string, unknown>
}

/**
 * Replaces the spec components in `document` with what `bundle` shows for them: a token as its
 * value, a table by mode, an instance as its image, and one the bundle has nothing for as the
 * name the Markdown gives. The result is plain elements, which any Comark renderer draws.
 */
export function resolveSpecElements(
  document: MarkdownDocument,
  bundle: SpecBundle,
  options: ResolveSpecOptions = {}
): void {
  const tags = new Set<string>(Object.values(SPEC_ELEMENTS))
  visit(
    document,
    (node) => isElement(node) && tags.has(node[0]) && (options.where?.(node) ?? true),
    (node) => (isElement(node) ? resolved(node, bundle, options.props ?? elementProps) : undefined)
  )
}

/** The parser plugins a spec's Markdown is written with: components, attributes, task lists. */
export function specSyntax(): ComarkPlugin[] {
  return [components(), attributes(), taskList()]
}

const specBundlePlugin = defineComarkPlugin((bundle?: SpecBundle) => ({
  name: 'open-pencil-spec-bundle',
  post: (state) => {
    if (bundle) resolveSpecElements(state.tree, bundle)
  }
}))

/**
 * The Comark plugins that render `bundle`'s spec with any Comark renderer: the spec's syntax,
 * and its components resolved to plain elements once the Markdown is parsed.
 */
export function specBundle(bundle: SpecBundle): ComarkPlugin[] {
  return [...specSyntax(), specBundlePlugin(bundle)]
}
