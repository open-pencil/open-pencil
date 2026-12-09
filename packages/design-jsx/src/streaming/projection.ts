import type { SyntaxNode } from '@lezer/common'
import { decodeHTML } from 'entities'

import { appendAll } from '@open-pencil/std/arrays'

import { DESIGN_JSX_ELEMENTS } from '../elements'
import { FRAGMENT, type TreeNode } from '../tree'
import { readLiteral } from './literals'

const ELEMENT_TYPES = new Map(
  DESIGN_JSX_ELEMENTS.map(({ name, runtimeType }) => [name, runtimeType])
)
const STREAMED_PROPS = new Map(
  DESIGN_JSX_ELEMENTS.flatMap(({ runtimeType, streamedProp }) =>
    streamedProp ? [[runtimeType, streamedProp] as const] : []
  )
)
/** The longest escape a string can end in mid-way, such as an unfinished \u{1F600}. */
const MAX_PARTIAL_ESCAPE = 9
const MAX_PREVIEW_DEPTH = 100
const MAX_PREVIEW_NODES = 10_000

export interface JSXPreviewNode extends TreeNode {
  /** Stable identity within an append-only source stream; not a permanent scene node ID. */
  sourceStart: number
  children: (JSXPreviewNode | string)[]
  /** The prop whose string is still being written: the element shows what it holds so far. */
  streaming?: string
}

export interface JSXPreviewPending {
  from: number
  to: number
  reason: 'incomplete' | 'unsupported'
}

export interface JSXPreviewSnapshot {
  tree: JSXPreviewNode | null
  pending: JSXPreviewPending[]
}

function children(node: SyntaxNode): SyntaxNode[] {
  const result: SyntaxNode[] = []
  for (let child = node.firstChild; child; child = child.nextSibling) result.push(child)
  return result
}

/** Where a JS string's closing quote is in its text from after the opening quote, or -1. */
function closingQuote(text: string, quote: string): number {
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '\\') index++
    else if (text[index] === quote) return index
  }
  return -1
}

/**
 * The string `tail` begins, which follows `prop=` at the end of the source, as an attribute
 * string or a JS string in braces: closed once it has ended, which the finished attribute
 * holds, or what it holds so far. Null for anything else, such as a template literal, which a
 * finished element does not read either.
 */
function streamedString(tail: string): { closed: true } | { written: string } | null {
  if (tail.startsWith('"')) {
    if (tail.includes('"', 1)) return { closed: true }
    // Don't flash a partial entity as literal text.
    const written = tail.slice(1).replace(/&(?:#x?[\da-f]*|[a-z]*)$/i, '')
    return { written: decodeHTML(written.replace(/\r\n|[\r\n\t]/g, ' ')) }
  }
  const quoted = /^\{\s*(["'])/.exec(tail)
  const quote = quoted?.[1]
  if (!quoted || !quote) return null
  const written = tail.slice(quoted[0].length)
  const end = closingQuote(written, quote)
  if (end >= 0) {
    // The attribute closes with its brace; until then the whole string is what it holds so far.
    if (/^\s*\}/.test(written.slice(end + 1))) return { closed: true }
    const literal = readLiteral(quote + written.slice(0, end + 1))
    return typeof literal?.value === 'string' ? { written: literal.value } : null
  }
  // An escape cut mid-way reads only once it ends, so drop what it has written so far.
  for (let cut = 0; cut <= Math.min(MAX_PARTIAL_ESCAPE, written.length); cut++) {
    const literal = readLiteral(quote + written.slice(0, written.length - cut) + quote)
    if (typeof literal?.value === 'string') return { written: literal.value }
  }
  return null
}

function hasError(node: SyntaxNode): boolean {
  let error = false
  node.cursor().iterate((child) => {
    if (child.type.isError) error = true
    return !error
  })
  return error
}

/** Match JSX's line-oriented whitespace handling, rather than HTML whitespace collapsing. */
function textValue(raw: string): string {
  const lines = raw.split(/\r\n|\n|\r/)
  const lastNonEmpty = lines.findLastIndex((line) => /[^ \t]/.test(line))
  return lines
    .map((line, index) => {
      let value = line.replaceAll('\t', ' ')
      if (index > 0) value = value.replace(/^ +/, '')
      if (index < lines.length - 1) value = value.replace(/ +$/, '')
      return value && index < lastNonEmpty ? `${value} ` : value
    })
    .join('')
}

export function projectPreview(root: SyntaxNode, source: string): JSXPreviewSnapshot {
  const pending: JSXPreviewPending[] = []
  let nodeCount = 0
  const raw = (node: SyntaxNode) => source.slice(node.from, node.to)
  const defer = (node: SyntaxNode, reason: JSXPreviewPending['reason']) => {
    pending.push({ from: node.from, to: node.to, reason })
  }

  function expression(node: SyntaxNode) {
    if (hasError(node) || !raw(node).endsWith('}')) {
      defer(node, 'incomplete')
      return null
    }
    const value = readLiteral(raw(node).slice(1, -1))
    if (!value) defer(node, 'unsupported')
    return value
  }

  /** The opening tag's props, from the attributes that begin before `end` when it is given. */
  function attributes(opening: SyntaxNode, end = opening.to): Record<string, unknown> | null {
    const props: Record<string, unknown> = {}
    for (const attribute of children(opening)) {
      if (attribute.from >= end) break
      if (attribute.name === 'JSXSpreadAttribute') {
        // A spread can change any prop, so don't guess the element's appearance.
        defer(attribute, 'unsupported')
        return null
      }
      if (attribute.name !== 'JSXAttribute') continue
      const keyNode = attribute.firstChild
      if (keyNode?.name !== 'JSXIdentifier') {
        defer(attribute, 'unsupported')
        continue
      }
      const key = raw(keyNode)
      const valueNode = attribute.lastChild
      let value: unknown = true
      if (valueNode && valueNode !== keyNode && valueNode.from !== keyNode.from) {
        if (valueNode.name === 'JSXAttributeValue') {
          value = decodeHTML(
            raw(valueNode)
              .slice(1, -1)
              .replace(/\r\n|[\r\n\t]/g, ' ')
          )
        } else if (valueNode.name === 'JSXEscape') {
          const literal = expression(valueNode)
          if (!literal) continue
          value = literal.value
        } else {
          defer(attribute, 'unsupported')
          continue
        }
      }
      // defineProperty handles __proto__ as data, never as a prototype mutation.
      Object.defineProperty(props, key, {
        value,
        enumerable: true,
        configurable: true,
        writable: true
      })
    }
    return props
  }

  function element(node: SyntaxNode, depth: number): JSXPreviewNode | null {
    if (depth > MAX_PREVIEW_DEPTH || ++nodeCount > MAX_PREVIEW_NODES) {
      throw new RangeError('JSX preview tree limit exceeded')
    }
    const opening = node.firstChild
    if (!opening || !['JSXOpenTag', 'JSXSelfClosingTag', 'JSXFragmentTag'].includes(opening.name)) {
      defer(node, 'unsupported')
      return null
    }
    // Recovery can synthesize a self-closing tag without an authored />.
    const delimiter = opening.lastChild
    if (hasError(opening) || !delimiter || !['>', '/>'].includes(raw(delimiter))) {
      defer(opening, 'incomplete')
      return streamingElement(node, opening)
    }
    const tagName = opening.getChild('JSXIdentifier') ?? opening.getChild('JSXBuiltin')
    const fragment = raw(opening) === '<>'
    const name = tagName ? raw(tagName) : ''
    const type = fragment
      ? FRAGMENT
      : (ELEMENT_TYPES.get(name) ?? (/^[a-z][\w-]*$/.test(name) ? name : null))
    if (type === null) {
      defer(opening, 'unsupported')
      return null
    }
    const props = attributes(opening)
    if (!props) return null
    const result: JSXPreviewNode = { type, props, children: [], sourceStart: node.from }
    appendChildren(node, result, depth)
    return result
  }

  /**
   * An element whose opening tag is still being written, shown when it streams a prop: with the
   * props written so far and its streamed string as written so far, once that string has begun.
   */
  function streamingElement(node: SyntaxNode, opening: SyntaxNode): JSXPreviewNode | null {
    const tagName = opening.getChild('JSXIdentifier')
    const type = tagName ? ELEMENT_TYPES.get(raw(tagName)) : undefined
    const prop = type ? STREAMED_PROPS.get(type) : undefined
    if (!type || !prop || opening.to !== source.length) return null
    // The prop's own attribute: its key is in the tree even while its value is unfinished.
    const key = children(opening).find(
      (attribute) =>
        attribute.name === 'JSXAttribute' &&
        attribute.firstChild?.name === 'JSXIdentifier' &&
        raw(attribute.firstChild) === prop
    )?.firstChild
    if (!key) return null
    const value = streamedString(source.slice(key.to).replace(/^\s*=\s*/, ''))
    if (value === null) return null
    if ('closed' in value) {
      const props = attributes(opening)
      return props && typeof props[prop] === 'string'
        ? { type, props, children: [], sourceStart: node.from, streaming: prop }
        : null
    }
    // What follows the key is the unfinished string, which recovery may read as other props.
    const props = attributes(opening, key.from)
    if (!props) return null
    Object.defineProperty(props, prop, {
      value: value.written,
      enumerable: true,
      configurable: true,
      writable: true
    })
    return { type, props, children: [], sourceStart: node.from, streaming: prop }
  }

  function appendChildren(node: SyntaxNode, result: JSXPreviewNode, depth: number): void {
    for (const child of children(node).slice(1)) {
      if (child.name === 'JSXElement') {
        const projected = element(child, depth + 1)
        // A nested fragment adds its children, as it does in rendered trees.
        if (projected?.type === FRAGMENT) appendAll(result.children, projected.children)
        else if (projected) result.children.push(projected)
      } else if (child.name === 'JSXText') {
        let value = raw(child)
        if (child.to === source.length) {
          // Don't flash a partial entity or a split UTF-16 surrogate as literal text.
          value = value.replace(/&(?:#x?[\da-f]*|[a-z]*)$/i, '').replace(/[\uD800-\uDBFF]$/, '')
        }
        value = decodeHTML(textValue(value))
        if (value) result.children.push(value)
      } else if (child.name === 'JSXEscape') {
        const literal = expression(child)
        if (literal && (typeof literal.value === 'string' || typeof literal.value === 'number')) {
          result.children.push(String(literal.value))
        } else if (literal && typeof literal.value === 'object' && literal.value !== null) {
          defer(child, 'unsupported')
        }
      } else if (child.type.isError || hasError(child)) {
        defer(child, 'incomplete')
      }
    }
  }

  const first = root.firstChild
  if (!first) return { tree: null, pending }
  if (first.name !== 'JSXElement') {
    defer(first, hasError(root) ? 'incomplete' : 'unsupported')
    return { tree: null, pending }
  }
  return { tree: element(first, 0), pending }
}
