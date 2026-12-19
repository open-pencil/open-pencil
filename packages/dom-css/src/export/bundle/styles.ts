import { CORNER_SHAPE_SUPPORT, splitSupported } from '#dom-css/supports'
import { tokenStylesheet, type TokenStylesheetFormat } from '#dom-css/tokens/stylesheet'
import type { DesignDocument, DesignNode, DesignStyleDeclaration } from '#dom-css/types'
import cssesc from 'cssesc'
import { omit, pick } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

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

/** The rule for what a style holds for browsers with `corner-shape`; empty for a style without any. */
function supportedRule(selector: string, style: DesignStyleDeclaration | undefined): string {
  const declarations = styleDeclarations(splitSupported(style).supported)
  return declarations ? `@supports ${CORNER_SHAPE_SUPPORT}{${selector}{${declarations}}}` : ''
}

/**
 * A class named by all a smoothed corner's rules declare, as a Tailwind utility is by its value,
 * so equal corners share them and no two different ones do.
 */
function cornerClass(...declared: DesignStyleDeclaration[]): string {
  const written = declared
    .flatMap((style) => Object.entries(style))
    .map(([property, value]) => (property === 'border-radius' ? value : `${property}:${value}`))
  return `op-corner-${written.join('/').replaceAll('_', '\\_').replaceAll(' ', '_')}`
}

/**
 * `nodes` left styled inline but for what a smoothed corner draws differently where browsers have
 * `corner-shape`: a `style` attribute holds no condition and wins over a rule that does, so those
 * properties go to a class, whose rules a `<style>` beside the layers holds.
 */
export function supportedClasses(nodes: readonly DesignNode[]): {
  nodes: DesignNode[]
  css: string
} {
  const rules = new Map<string, string>()
  const styled = mapElements(nodes, (node, children) => {
    const { plain, supported } = splitSupported(node.inlineStyle)
    if (isEmptyObject(supported)) return { ...node, children }
    const properties = Object.keys(supported)
    const everywhere = pick(plain, properties)
    const name = cornerClass(everywhere, supported)
    const selector = `.${cssesc(name, { isIdentifier: true })}`
    const rule = styleDeclarations(everywhere)
    rules.set(
      name,
      `${rule ? `${selector}{${rule}}` : ''}${supportedRule(selector, node.inlineStyle)}`
    )
    return {
      ...node,
      attrs: { ...node.attrs, class: mergeClassNames(node.attrs.class, name) ?? name },
      inlineStyle: omit(plain, properties),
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
