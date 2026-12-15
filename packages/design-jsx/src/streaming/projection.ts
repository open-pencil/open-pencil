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

/** An attribute string's text: JSX reads its line breaks and tabs as spaces. */
function attributeText(written: string): string {
  return decodeHTML(written.replace(/\r\n|[\r\n\t]/g, ' '))
}

/** Text that ends the source, without an entity it has only begun, which would flash as text. */
function withoutPartialEntity(text: string): string {
  return text.replace(/&(?:#x?[\da-f]*|[a-z]*)$/i, '')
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
  /**
   * Where an attribute string still being written begins, once a streamed prop has read it to
   * the end of the source: what recovery put after that point belongs to the string.
   */
  let streamedFrom = source.length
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
          value = attributeText(raw(valueNode).slice(1, -1))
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
   * What a string attribute ending the source holds so far: closed once its value has ended,
   * which the finished attribute holds, null when it is no string the element would read, such
   * as a template literal. A JS string in braces is the grammar's String token, which ends with
   * the brace after it. An attribute string still open, in either quote, is read from its `=` to
   * the end of the source, since recovery gives it more than one shape and can even end the
   * tag before it.
   */
  function writtenSoFar(
    attribute: SyntaxNode
  ): { closed: true } | { written: string; from: number } | null {
    const equals = attribute.getChild('Equals')
    if (!equals) return null
    const value = attribute.lastChild
    if (value?.name === 'JSXAttributeValue') return { closed: true }
    const start = source.length - source.slice(equals.to).trimStart().length
    const quote = source.charAt(start)
    if (quote === '"' || quote === "'") {
      const text = source.slice(start + 1)
      if (text.includes(quote)) return null
      return { written: attributeText(withoutPartialEntity(text)), from: start }
    }
    if (value?.name !== 'JSXEscape' || value.firstChild?.name !== '{') return null
    const string = value.getChild('String')
    if (!string) return null
    if (value.lastChild?.name === '}') return { closed: true }
    const written = stringSoFar(string)
    return written === null ? null : { written, from: string.from }
  }

  /**
   * A JS string token's value so far: what it holds once it ends with its quote, or up to an
   * escape it has only begun, which reads only once the grammar has the whole escape.
   */
  function stringSoFar(string: SyntaxNode): string | null {
    const text = raw(string)
    const quote = text.charAt(0)
    const escapes = string.getChildren('Escape')
    const lastEscapeEnd = (escapes.at(-1)?.to ?? string.from + 1) - string.from
    const closed = text.length > 1 && text.endsWith(quote) && lastEscapeEnd < text.length
    if (closed) {
      const literal = readLiteral(text)
      return typeof literal?.value === 'string' ? literal.value : null
    }
    const begunEscape = text.indexOf('\\', lastEscapeEnd)
    const written = begunEscape === -1 ? text : text.slice(0, begunEscape)
    const literal = readLiteral(written + quote)
    return typeof literal?.value === 'string' ? literal.value : null
  }

  /**
   * An element whose opening tag is still being written, shown when it streams a prop: with the
   * props written so far and its streamed string as written so far, once that string has begun.
   */
  function streamingElement(node: SyntaxNode, opening: SyntaxNode): JSXPreviewNode | null {
    const tagName = opening.getChild('JSXIdentifier')
    const type = tagName ? ELEMENT_TYPES.get(raw(tagName)) : undefined
    const prop = type ? STREAMED_PROPS.get(type) : undefined
    if (!type || !prop) return null
    // The prop's own attribute: its key is in the tree even while its value is unfinished.
    const attribute = children(opening).find(
      (child) =>
        child.name === 'JSXAttribute' &&
        child.firstChild?.name === 'JSXIdentifier' &&
        raw(child.firstChild) === prop
    )
    const key = attribute?.firstChild
    if (!attribute || !key) return null
    const written = writtenSoFar(attribute)
    if (written === null) return null
    if ('closed' in written) {
      // A finished value streams no more; the tag waits unless it is what ends the source, but
      // for the / of its /> that recovery leaves outside it.
      if (!/^\s*\/?$/.test(source.slice(opening.to))) return null
      const props = attributes(opening)
      if (!props || typeof props[prop] !== 'string') return null
      streamedFrom = opening.to
      return { type, props, children: [], sourceStart: node.from, streaming: prop }
    }
    // What follows the key is the unfinished string, which recovery may read as other props.
    const props = attributes(opening, key.from)
    if (!props) return null
    streamedFrom = written.from
    Object.defineProperty(props, prop, {
      value: written.written,
      enumerable: true,
      configurable: true,
      writable: true
    })
    return { type, props, children: [], sourceStart: node.from, streaming: prop }
  }

  function appendChildren(node: SyntaxNode, result: JSXPreviewNode, depth: number): void {
    for (const child of children(node).slice(1)) {
      if (child.from >= streamedFrom) break
      if (child.name === 'JSXElement') {
        const projected = element(child, depth + 1)
        // A nested fragment adds its children, as it does in rendered trees.
        if (projected?.type === FRAGMENT) appendAll(result.children, projected.children)
        else if (projected) result.children.push(projected)
      } else if (child.name === 'JSXText') {
        let value = raw(child)
        if (child.to === source.length) {
          // Don't flash a partial entity or a split UTF-16 surrogate as literal text.
          value = withoutPartialEntity(value).replace(/[\uD800-\uDBFF]$/, '')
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
