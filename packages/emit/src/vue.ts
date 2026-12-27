import { escapeAttribute, escapeText } from 'entities'

import { printExpression, printModule, string, type SyntaxNode } from './estree'
import { styleText } from './html'

/**
 * Text and attribute values are escaped as HTML by `entities`. Vue also reads `{{` as an
 * interpolation before it decodes entities, so text writes `{` as one too and a design's text
 * can never become template syntax.
 */
const templateText = (value: string) => escapeText(value).replaceAll('{', '&#123;')

/**
 * Text whose white space Vue's compiler condenses: tabs, line breaks, and runs of spaces become
 * one space, and text that is only white space can be dropped. Writing the white space as
 * entities would not keep it, since Vue decodes them before it condenses.
 */
const CONDENSED_TEXT = /[\t\n\f\r]| {2}|^ $/

/**
 * A string literal for an interpolation, where Vue reads `}}` as its end and decodes entities,
 * and where an HTML parser, such as an editor's, reads `<` as a tag.
 */
const interpolatedString = (value: string) =>
  printExpression(string(value)).replace(
    /[&<}]/g,
    (char) => `\\x${char.charCodeAt(0).toString(16).toUpperCase()}`
  )

export type VueAttribute =
  | { type: 'static'; name: string; value: string }
  /** `:name="expression"` */
  | { type: 'bound'; name: string; expression: SyntaxNode }
  /** `v-model="expression"`, or `v-model:argument` */
  | { type: 'model'; argument?: string; expression: SyntaxNode }
  /** `v-if="expression"`: the element renders only while the expression holds. */
  | { type: 'if'; expression: SyntaxNode }
  /**
   * `v-bind="expression"`: every attribute of an object, such as `$attrs`. Attributes after it
   * override its own of the same name, as Vue merges them in order.
   */
  | { type: 'spread'; expression: SyntaxNode }
  /** `#name` on a `<template>`: the content it holds fills the component's slot of that name. */
  | { type: 'slot'; name: string }

export interface VueElement {
  type: 'element'
  tag: string
  attributes: VueAttribute[]
  children: VueNode[]
}

export interface VueText {
  type: 'text'
  value: string
}

/** `{{ expression }}`, printed from a syntax tree so it holds only what the tree says. */
export interface VueInterpolation {
  type: 'interpolation'
  expression: SyntaxNode
}

export type VueNode = VueElement | VueText | VueInterpolation

export const attribute = (name: string, value: string): VueAttribute => ({
  type: 'static',
  name,
  value
})

export const bound = (name: string, expression: SyntaxNode): VueAttribute => ({
  type: 'bound',
  name,
  expression
})

export const model = (expression: SyntaxNode, argument?: string): VueAttribute => ({
  type: 'model',
  argument,
  expression
})

export const renderIf = (expression: SyntaxNode): VueAttribute => ({ type: 'if', expression })

export const spread = (expression: SyntaxNode): VueAttribute => ({ type: 'spread', expression })

export const slotTarget = (name: string): VueAttribute => ({ type: 'slot', name })

export const element = (
  tag: string,
  attributes: VueAttribute[] = [],
  children: VueNode[] = []
): VueElement => ({ type: 'element', tag, attributes, children })

export const text = (value: string): VueText => ({ type: 'text', value })

export const interpolation = (expression: SyntaxNode): VueInterpolation => ({
  type: 'interpolation',
  expression
})

function printAttribute(item: VueAttribute): string {
  if (item.type === 'static') return `${item.name}="${escapeAttribute(item.value)}"`
  if (item.type === 'slot') return `#${item.name}`
  const value = escapeAttribute(printExpression(item.expression))
  if (item.type === 'bound') return `:${item.name}="${value}"`
  if (item.type === 'if') return `v-if="${value}"`
  if (item.type === 'spread') return `v-bind="${value}"`
  return `${item.argument ? `v-model:${item.argument}` : 'v-model'}="${value}"`
}

/** Joins neighbouring texts, which Vue reads as one, so white space across them is seen whole. */
function joinTexts(nodes: readonly VueNode[]): VueNode[] {
  const joined: VueNode[] = []
  for (const node of nodes) {
    const previous = joined.at(-1)
    if (node.type === 'text' && previous?.type === 'text')
      joined[joined.length - 1] = text(previous.value + node.value)
    else joined.push(node)
  }
  return joined
}

/** Markup with nothing added around it, as text content needs. */
function printInline(node: VueNode): string {
  if (node.type === 'text')
    return CONDENSED_TEXT.test(node.value)
      ? `{{ ${interpolatedString(node.value)} }}`
      : templateText(node.value)
  if (node.type === 'interpolation') {
    const expression = printExpression(node.expression)
    // The template ends an interpolation at the first `}}`, wherever it falls.
    if (expression.includes('}}'))
      throw new Error(`An interpolated expression cannot contain "}}": ${expression}`)
    return `{{ ${expression} }}`
  }
  const open = [node.tag, ...node.attributes.map(printAttribute)].join(' ')
  if (node.children.length === 0) return `<${open} />`
  return `<${open}>${joinTexts(node.children).map(printInline).join('')}</${node.tag}>`
}

function printNode(node: VueNode, depth: number): string {
  const indent = '  '.repeat(depth)
  // Vue renders whitespace between text and elements as a space, so an element with text or
  // an interpolation in it keeps its children on its own line, exactly as given.
  if (node.type !== 'element' || node.children.some((child) => child.type !== 'element'))
    return `${indent}${printInline(node)}`
  const open = [node.tag, ...node.attributes.map(printAttribute)].join(' ')
  if (node.children.length === 0) return `${indent}<${open} />`
  const children = node.children.map((child) => printNode(child, depth + 1))
  return [`${indent}<${open}>`, ...children, `${indent}</${node.tag}>`].join('\n')
}

/** A template's markup, one element per line. */
export function printTemplate(root: VueNode): string {
  return printNode(root, 0)
}

export interface VueComponent {
  /** The `<script setup lang="ts">` body, a TypeScript program from `es`. */
  script: SyntaxNode
  template: VueNode
  /** Stylesheet text for a `<style scoped>` block. */
  style?: string
}

/** A script or style block holding `content`. */
const block = (tag: string, content: string) =>
  `<${tag}>\n${content.trim()}\n</${tag.split(' ')[0]}>`

/** Whether a component's script has anything to write, so it gets a script block. */
const hasScript = (script: SyntaxNode) => printModule(script).trim() !== ''

function templateElements(node: VueNode): VueElement[] {
  return node.type === 'element' ? [node, ...node.children.flatMap(templateElements)] : []
}

/**
 * The elements `printComponent` writes, in the order they open: the template's own, between
 * `null`s for the script, template, and style blocks that hold them.
 */
export function componentElements({
  script,
  template,
  style
}: VueComponent): (VueElement | null)[] {
  return [
    ...(hasScript(script) ? [null] : []),
    null,
    ...templateElements(template),
    ...(style ? [null] : [])
  ]
}

/** A single-file component: script setup, template, and scoped style. */
export function printComponent({ script, template, style }: VueComponent): string {
  const code = printModule(script)
  // A component with nothing to import or declare has no script block.
  const blocks = [
    ...(code.trim() ? [block('script setup lang="ts"', code)] : []),
    `<template>\n${printNode(template, 1)}\n</template>`,
    ...(style ? [block('style scoped', styleText(style))] : [])
  ]
  return `${blocks.join('\n\n')}\n`
}
