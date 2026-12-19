import { CORNER_SHAPE_SUPPORT, splitSupported } from '#dom-css/supports'
import { tokenStylesheet, type TokenStylesheetFormat } from '#dom-css/tokens/stylesheet'
import type { DesignDocument, DesignNode, DesignStyleDeclaration } from '#dom-css/types'

import { mapElements, mergeClassNames, styleDeclarations } from '../html'

/**
 * The stylesheet for the tokens the document references, in the format the page needs: plain
 * custom properties for inline styles, `@theme` for Tailwind, so token utilities compile.
 */
export async function tokenCSS(
  document: DesignDocument,
  format: TokenStylesheetFormat
): Promise<string> {
  const { tokens, sourceGraph } = document
  if (!tokens || !sourceGraph || tokens.used.size === 0) return ''
  const variables = tokens.stylesheetVariables()
  const { css } = await tokenStylesheet(sourceGraph, {
    format,
    include: (variable) => variables.has(variable.id)
  })
  return css
}

/**
 * The rule for what a style holds for browsers with `corner-shape`, empty for a style without any.
 * `important` wins over the element's own `style` attribute.
 */
function supportedRule(
  selector: string,
  style: DesignStyleDeclaration | undefined,
  important = ''
): string {
  const declarations = Object.entries(splitSupported(style).supported)
    .map(([property, value]) => `${property}: ${value}${important}`)
    .join('; ')
  return declarations && `@supports ${CORNER_SHAPE_SUPPORT}{${selector}{${declarations}}}`
}

/** A class for a smoothed corner, named by what it declares, so equal corners share its rule. */
function cornerClass(style: DesignStyleDeclaration): string {
  const { supported } = splitSupported(style)
  const written = Object.values(supported).join(' ').replaceAll('.', '_')
  return `op-corner-${written.replace(/[^\w]+/g, '-').replace(/-$/, '')}`
}

/**
 * `nodes` left styled inline, with a class on each smoothed layer and the rules for a `<style>`
 * beside them: a `style` attribute cannot hold a condition.
 */
export function supportedClasses(nodes: readonly DesignNode[]): {
  nodes: DesignNode[]
  css: string
} {
  const rules = new Map<string, string>()
  const styled = mapElements(nodes, (node, children) => {
    const name = node.inlineStyle && cornerClass(node.inlineStyle)
    const rule = name && supportedRule(`.${name}`, node.inlineStyle, ' !important')
    if (!rule) return { ...node, children }
    rules.set(name, rule)
    return {
      ...node,
      attrs: { ...node.attrs, class: mergeClassNames(node.attrs.class, name) ?? name },
      children
    }
  })
  return { nodes: styled, css: [...rules.values()].join('') }
}

/**
 * `nodes` with each element's inline style moved into a rule of its own class, `op-0`, `op-1`, …
 * in the order the elements close, and the rules for a stylesheet.
 */
export function styleClasses(nodes: readonly DesignNode[]): {
  nodes: DesignNode[]
  rules: string[]
} {
  const rules: string[] = []
  const styled = mapElements(nodes, (node, children) => {
    const style = node.inlineStyle && styleDeclarations(node.inlineStyle)
    if (!style) return { ...node, children }
    const className = `op-${rules.length.toString(36)}`
    rules.push(`.${className}{${style}}${supportedRule(`.${className}`, node.inlineStyle)}`)
    return {
      ...node,
      attrs: { ...node.attrs, class: mergeClassNames(node.attrs.class, className) ?? className },
      inlineStyle: undefined,
      children
    }
  })
  return { nodes: styled, rules }
}

/**
 * Tailwind's theme and utilities, read once. Its compiler is made for each page: it keeps every
 * class it has built, so a page's stylesheet would hold the classes of the pages before it.
 */
let tailwindSources: Promise<[theme: string, utilities: string]> | undefined

async function readTailwindSources(): Promise<[theme: string, utilities: string]> {
  const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises')
  return Promise.all([
    readFile(new URL(import.meta.resolve('tailwindcss/theme.css')), 'utf8'),
    readFile(new URL(import.meta.resolve('tailwindcss/utilities.css')), 'utf8')
  ])
}

/** The CSS Tailwind writes for `classNames`, with the page's token theme. */
export async function compileTailwindClasses(
  classNames: string[],
  tokens: string
): Promise<string> {
  if (classNames.length === 0) return ''
  tailwindSources ??= readTailwindSources()
  const [{ compile }, [theme, utilities]] = await Promise.all([
    import('tailwindcss'),
    tailwindSources
  ])
  const compiler = await compile(`${theme}\n${tokens}\n${utilities}`)
  return compiler.build(classNames)
}
