/** Compiles one component file to a CommonJS module and its CSS, inside the host frame. */
import { uniq } from 'es-toolkit'
import { transform } from 'sucrase'
import { compileScript, compileStyle, compileTemplate, parse } from 'vue/compiler-sfc'

import type { ComponentFramework } from '@open-pencil/code-components/schema'
import { CODE_SOURCE_ATTRIBUTE, codeSourceText } from '@open-pencil/scene-graph/code-components'
import { isRecord } from '@open-pencil/std/records'

/** The slot content goes to when it names none. */
const DEFAULT_SLOT = 'default'

export interface CompiledComponent {
  /** A CommonJS module whose default export is the component. */
  code: string
  css: string
  /** The slots the component declares, where its source says: a Vue template's `<slot>`s. */
  slots: string[]
}

const COMPONENT = '__component'

/** TypeScript, and JSX where the file has it, to a CommonJS module the frame can evaluate. */
function commonJS(code: string, filename: string, jsx: boolean): string {
  return transform(code, {
    transforms: jsx ? ['typescript', 'jsx', 'imports'] : ['typescript', 'imports'],
    jsxRuntime: 'automatic',
    // The development runtime is told where each element is written (`mount.ts`).
    production: false,
    filePath: filename
  }).code
}

/** A node of a Vue template as its parser reads it: an element has a tag, props, and children. */
interface TemplateNode {
  type: number
  tag?: string
  /** What an element is: a native one, a component, a `<slot>`, or a `<template>`. */
  tagType?: number
  props?: unknown[]
  children?: unknown[]
  loc?: { start: { line: number; column: number } }
}

/** A static attribute or a directive of a template element. */
interface TemplateProp {
  type: number
  name: string
  value?: { content: string }
}

const ELEMENT = 1
const TEXT = 2
const ATTRIBUTE = 6
const NATIVE_ELEMENT = 0

/**
 * Writes on each native element of a Vue template where the file writes it, as the attribute a
 * rendered layer keeps. A component takes none: it would fall through to its root, over the
 * root's own.
 */
function stampSource(node: unknown): void {
  if (!isTemplateNode(node) || node.type !== ELEMENT || node.tagType !== NATIVE_ELEMENT) return
  if (!node.loc || !node.props) return
  const { line, column } = node.loc.start
  // The compiler counts columns from one in a template and lines from one in the file.
  const content = codeSourceText({ line, column })
  node.props.push({
    type: ATTRIBUTE,
    name: CODE_SOURCE_ATTRIBUTE,
    nameLoc: node.loc,
    value: { type: TEXT, content, loc: node.loc },
    loc: node.loc
  })
}

function isTemplateNode(value: unknown): value is TemplateNode {
  return isRecord(value) && typeof value.type === 'number'
}

/**
 * The slots a Vue template declares, in the order it writes them: each `<slot>` by its `name`,
 * or `default`. One named by an expression is not known until it runs, and is left out.
 */
function templateSlots(root: unknown): string[] {
  const names: string[] = []
  const visit = (node: unknown) => {
    if (!isTemplateNode(node)) return
    if (node.type === ELEMENT && node.tag === 'slot') {
      const props = (node.props ?? []) as TemplateProp[]
      const named = props.find((prop) => prop.name === 'name' || prop.name === 'bind')
      if (!named) names.push(DEFAULT_SLOT)
      else if (named.type === ATTRIBUTE && named.value) names.push(named.value.content)
    }
    for (const child of node.children ?? []) visit(child)
  }
  visit(root)
  return uniq(names)
}

function compileVue(source: string, filename: string, scope: string): CompiledComponent {
  const { descriptor, errors } = parse(source, { filename })
  const parseError = errors.at(0)
  if (parseError) throw parseError
  const id = `data-v-${scope}`
  const scoped = descriptor.styles.some((style) => style.scoped)

  let code: string
  if (descriptor.scriptSetup) {
    code = compileScript(descriptor, {
      id,
      inlineTemplate: true,
      genDefaultAs: COMPONENT,
      templateOptions: { compilerOptions: { nodeTransforms: [stampSource] } }
    }).content
  } else {
    const script = descriptor.script
      ? compileScript(descriptor, { id, genDefaultAs: COMPONENT })
      : undefined
    code = script?.content ?? `const ${COMPONENT} = {}`
    if (descriptor.template) {
      const template = compileTemplate({
        source: descriptor.template.content,
        // The file's own tree, whose places are counted in the file rather than the template.
        ast: descriptor.template.ast,
        filename,
        id,
        scoped,
        compilerOptions: { bindingMetadata: script?.bindings, nodeTransforms: [stampSource] }
      })
      const templateError = template.errors.at(0)
      if (templateError) {
        throw typeof templateError === 'string' ? new Error(templateError) : templateError
      }
      code += `\n${template.code}\n${COMPONENT}.render = render`
    }
  }
  if (scoped) code += `\n${COMPONENT}.__scopeId = ${JSON.stringify(id)}`
  code += `\nexport default ${COMPONENT}`

  const css = descriptor.styles.map((style) => {
    const compiled = compileStyle({ source: style.content, filename, id, scoped: style.scoped })
    const styleError = compiled.errors.at(0)
    if (styleError) throw styleError
    return compiled.code
  })
  return {
    code: commonJS(code, filename, false),
    css: css.join('\n'),
    slots: templateSlots(descriptor.template?.ast)
  }
}

/**
 * `source` compiled for `framework`. `scope` is unique to the mount: a Vue file's scoped styles
 * are keyed by it.
 */
export function compileComponent(
  framework: ComponentFramework,
  source: string,
  filename: string,
  scope: string
): CompiledComponent {
  if (framework === 'vue') return compileVue(source, filename, scope)
  return { code: commonJS(source, filename, true), css: '', slots: [] }
}

/**
 * Runs a compiled module and gives its default export. It imports only the modules `modules`
 * names: a component here has no dependencies but its framework.
 */
export function evaluateComponent(code: string, modules: Record<string, unknown>): unknown {
  const loaded: { exports: Record<string, unknown> } = { exports: {} }
  const load = (name: string): unknown => {
    if (name in modules) return modules[name]
    throw new Error(`Cannot import "${name}": a component here imports only its framework.`)
  }
  // eslint-disable-next-line typescript-eslint/no-implied-eval -- the host frame exists to run this code
  new Function('require', 'module', 'exports', code)(load, loaded, loaded.exports)
  return loaded.exports.default
}
