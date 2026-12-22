import { escapeAttribute, escapeText } from 'entities'
import { omit } from 'es-toolkit/object'
import { htmlVoidElements } from 'html-void-elements'
import { twirl } from 'twirlwind'

import { splitSupported } from '../supports'
import type {
  DesignDocument,
  DesignElement,
  DesignNode,
  DesignStyleDeclaration,
  DesignText
} from '../types'

export interface SerializeHTMLOptions {
  style?: 'inline' | 'tailwind'
  /** Custom properties declared in `@theme`; a `var()` naming one becomes its utility. */
  themeVariables?: readonly string[]
  /**
   * Puts each child of an element that holds only elements on its own indented line, for code
   * people read, where this says whitespace between the element's children changes nothing. An
   * element it refuses is written on one line with everything inside it.
   */
  indent?: (element: DesignElement) => boolean
}

/**
 * The elements HTML writes without a closing tag, as the HTML standard lists them, but SVG's
 * `<image>`, which the list has as HTML's old spelling of `<img>` and which closes in SVG.
 */
const VOID_ELEMENTS = new Set<string>(htmlVoidElements.filter((tag) => tag !== 'image'))

export function splitWhitespace(value: string): string[] {
  const parts: string[] = []
  let current = ''
  for (const char of value) {
    if (char === ' ' || char === '\n' || char === '\t' || char === '\r' || char === '\f') {
      if (current.length > 0) parts.push(current)
      current = ''
    } else {
      current += char
    }
  }
  if (current.length > 0) parts.push(current)
  return parts
}

function serializeText(node: DesignText): string {
  return escapeText(node.text)
}

/**
 * A style's declarations for every browser as CSS writes them in a rule or a `style` attribute;
 * none for none. Those for browsers with `corner-shape` take a rule of their own (`supportedRule`).
 */
export function styleDeclarations(style: DesignStyleDeclaration | undefined): string | undefined {
  const declarations = Object.entries(splitSupported(style).plain)
    .filter(([, value]) => value !== '')
    .map(([property, value]) => `${property}: ${value}`)
    .join('; ')
  return declarations || undefined
}

/** The Tailwind variant for browsers with `corner-shape`. */
export const SUPPORTED_VARIANT = 'supports-[corner-shape:round]:'

export function serializeTailwindClasses(
  node: DesignElement,
  themeVariables: readonly string[] = []
): string | undefined {
  const options = { theme: { variables: themeVariables } }
  const utilities = (style: DesignStyleDeclaration) =>
    twirl(styleDeclarations(style) ?? '', options)
  const { plain, supported } = splitSupported(node.inlineStyle)
  return mergeClassNames(
    utilities(plain),
    ...splitWhitespace(utilities(supported)).map((name) => `${SUPPORTED_VARIANT}${name}`)
  )
}

export function mergeClassNames(...values: Array<string | undefined>): string | undefined {
  const className = values
    .flatMap((value) => (value ? splitWhitespace(value) : []))
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .join(' ')
  return className.length > 0 ? className : undefined
}

function serializeAttrs(node: DesignElement): string {
  const style = styleDeclarations(node.inlineStyle)
  const attrs: Record<string, string | undefined> = { ...node.attrs }
  if (style) attrs.style = style
  // An attribute without a value, such as `hidden` or a scoped style's `data-v-1a2b3c`, keeps its
  // name: selectors such as `[data-v-1a2b3c]` match it, and dropping it unstyles the element.
  const serialized = Object.entries(attrs)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([name, value]) => (value === '' ? name : `${name}="${escapeAttribute(value)}"`))

  if (serialized.length === 0) return ''
  return ` ${serialized.join(' ')}`
}

/** Static HTML cannot play a shader, so its layer shows the still frame behind its content. */
const SHADER_FRAME_STYLE =
  'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-1;border-radius:inherit;corner-shape:inherit;pointer-events:none'

function shaderFrame(node: DesignElement): string {
  const frame = node.shader?.frame
  return frame ? `<img src="${escapeAttribute(frame)}" alt="" style="${SHADER_FRAME_STYLE}">` : ''
}

function serializeElement(
  node: DesignElement,
  options: SerializeHTMLOptions,
  depth: number
): string {
  // SVG names such as `linearGradient` keep their case, as an SVG parser needs them.
  const tagName = node.tagName
  const attrs = serializeAttrs(node)
  if (VOID_ELEMENTS.has(tagName.toLowerCase())) return `<${tagName}${attrs}>`
  const indented = options.indent?.(node) ?? false
  const inside = indented ? options : omit(options, ['indent'])
  const children = [
    shaderFrame(node),
    ...node.children.map((child) => writeNode(child, inside, depth + 1))
  ].filter((child) => child !== '')
  const block =
    indented && children.length > 0 && node.children.every((child) => child.type !== 'text')
  if (!block) return `<${tagName}${attrs}>${children.join('')}</${tagName}>`
  const inner = '  '.repeat(depth + 1)
  const outer = '  '.repeat(depth)
  return `<${tagName}${attrs}>\n${children.map((child) => inner + child).join('\n')}\n${outer}</${tagName}>`
}

function writeNode(node: DesignNode, options: SerializeHTMLOptions, depth: number): string {
  return node.type === 'text' ? serializeText(node) : serializeElement(node, options, depth)
}

/** Layers with their styles as `options.style` asks: Tailwind utilities, or left inline. */
function styledForHTML(
  nodes: readonly DesignNode[],
  options: SerializeHTMLOptions,
  themeVariables: readonly string[] | undefined
): readonly DesignNode[] {
  if (options.style !== 'tailwind') return nodes
  return tailwindClasses(nodes, options.themeVariables ?? themeVariables ?? []).nodes
}

export function serializeNode(node: DesignNode, options: SerializeHTMLOptions = {}): string {
  return styledForHTML([node], options, undefined)
    .map((styled) => writeNode(styled, options, 0))
    .join('')
}

/**
 * The elements `serializeHTML` writes, in the order they open: the document's own, and `null`
 * for a shader's still frame, which it adds in front of its layer's content.
 */
export function serializedElements(document: DesignDocument): (DesignElement | null)[] {
  const visit = (node: DesignNode): (DesignElement | null)[] => {
    if (node.type === 'text') return []
    if (VOID_ELEMENTS.has(node.tagName.toLowerCase())) return [node]
    return [node, ...(node.shader?.frame ? [null] : []), ...node.children.flatMap(visit)]
  }
  return document.children.flatMap(visit)
}

export function serializeHTML(
  document: DesignDocument,
  options: SerializeHTMLOptions = {}
): string {
  return styledForHTML(document.children, options, document.tokens?.themeVariables())
    .map((node) => writeNode(node, options, 0))
    .join(options.indent ? '\n' : '')
}

/** Maps every element of `nodes`, children first, leaving text as it is. */
export function mapElements(
  nodes: readonly DesignNode[],
  map: (node: DesignElement, children: DesignNode[]) => DesignElement
): DesignNode[] {
  return nodes.map((node) =>
    node.type === 'text' ? node : map(node, mapElements(node.children, map))
  )
}

/**
 * `nodes` with each element's inline style written as Tailwind utilities in its class, and the
 * class names every element takes, for the stylesheet that defines them. A style no utility
 * writes leaves the element's own `style` attribute as it is.
 */
export function tailwindClasses(
  nodes: readonly DesignNode[],
  themeVariables: readonly string[]
): { nodes: DesignNode[]; classNames: string[] } {
  const classNames = new Set<string>()
  const styled = mapElements(nodes, (node, children) => {
    const utilities = serializeTailwindClasses(node, themeVariables)
    const className = mergeClassNames(node.attrs.class, utilities)
    for (const name of splitWhitespace(className ?? '')) classNames.add(name)
    return {
      ...node,
      attrs: utilities
        ? { ...omit(node.attrs, ['style']), class: className ?? utilities }
        : node.attrs,
      inlineStyle: undefined,
      children
    }
  })
  return { nodes: styled, classNames: [...classNames] }
}
