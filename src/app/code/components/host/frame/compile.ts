/** Compiles one component file to a CommonJS module and its CSS, inside the host frame. */
import { transform } from 'sucrase'
import { compileScript, compileStyle, compileTemplate, parse } from 'vue/compiler-sfc'

import type { ComponentFramework } from '@/app/code/components/host/schema'

export interface CompiledComponent {
  /** A CommonJS module whose default export is the component. */
  code: string
  css: string
}

const COMPONENT = '__component'

/** TypeScript, and JSX where the file has it, to a CommonJS module the frame can evaluate. */
function commonJS(code: string, filename: string, jsx: boolean): string {
  return transform(code, {
    transforms: jsx ? ['typescript', 'jsx', 'imports'] : ['typescript', 'imports'],
    jsxRuntime: 'automatic',
    production: true,
    filePath: filename
  }).code
}

function compileVue(source: string, filename: string, scope: string): CompiledComponent {
  const { descriptor, errors } = parse(source, { filename })
  const parseError = errors.at(0)
  if (parseError) throw parseError
  const id = `data-v-${scope}`
  const scoped = descriptor.styles.some((style) => style.scoped)

  let code: string
  if (descriptor.scriptSetup) {
    code = compileScript(descriptor, { id, inlineTemplate: true, genDefaultAs: COMPONENT }).content
  } else {
    const script = descriptor.script
      ? compileScript(descriptor, { id, genDefaultAs: COMPONENT })
      : undefined
    code = script?.content ?? `const ${COMPONENT} = {}`
    if (descriptor.template) {
      const template = compileTemplate({
        source: descriptor.template.content,
        filename,
        id,
        scoped,
        compilerOptions: { bindingMetadata: script?.bindings }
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
  return { code: commonJS(code, filename, false), css: css.join('\n') }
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
  return { code: commonJS(source, filename, true), css: '' }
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
