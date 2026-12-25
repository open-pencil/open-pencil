/**
 * Reads the props a React component's TypeScript types declare, for a dev server to answer its
 * host page with. Only a project that has TypeScript installed is read; any other declares none.
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { uniq } from 'es-toolkit'
import type { ComponentDoc, PropItem } from 'react-docgen-typescript'
import type ts from 'typescript'

import type { ComponentProp } from './schema'

/** The constructor that makes a value of each primitive type a prop's type may name. */
const CONSTRUCTOR_BY_TYPE: Partial<Record<string, string>> = {
  string: 'String',
  number: 'Number',
  boolean: 'Boolean'
}

/** A literal as a type writes it, such as `"sm"` or `2`, as its value; nothing for any other. */
function literal(text: string): string | number | boolean | undefined {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? value
    : undefined
}

/** How a type writes that a prop may also be left empty, which is no value to pick. */
const EMPTY_VALUES: ReadonlySet<string> = new Set(['null', 'undefined'])

/** The values a type that is a union of literals names; none for one that names anything else. */
function literalOptions(type: PropItem['type']): (string | number | boolean)[] {
  if (type.name !== 'enum' || !Array.isArray(type.value)) return []
  const options = (type.value as { value: string }[])
    .filter((each) => !EMPTY_VALUES.has(each.value))
    .map((each) => literal(each.value))
  return options.every((option) => option !== undefined) ? options : []
}

/** How the editor reads a prop's type: the constructors of its values, and the values it names. */
function propTypes(type: PropItem['type']): Pick<ComponentProp, 'types' | 'options'> {
  const options = literalOptions(type)
  if (options.length > 0) {
    const types = uniq(options.map((option) => CONSTRUCTOR_BY_TYPE[typeof option] ?? ''))
    // A boolean is a union of its two values, and is toggled rather than picked.
    return types.length === 1 && types[0] === 'Boolean' ? { types } : { types, options }
  }
  // A union is named by how it is written, which says what it is where its values do not.
  const written = typeof type.raw === 'string' ? type.raw : type.name
  const primitive = CONSTRUCTOR_BY_TYPE[written]
  if (primitive) return { types: [primitive] }
  if (written.includes('=>')) return { types: ['Function'] }
  return { types: written.endsWith('[]') ? ['Array'] : [] }
}

/** A default a document can keep: a literal the component's parameters give the prop. */
function plainDefault(item: PropItem): Pick<ComponentProp, 'default'> {
  const value: unknown = (item.defaultValue as { value?: unknown } | null)?.value
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? { default: value }
    : {}
}

/** The props `doc` describes, but `children`, which a React component takes as its slot. */
export function docProps(doc: Pick<ComponentDoc, 'props'>): ComponentProp[] {
  return Object.values(doc.props)
    .filter((item) => item.name !== 'children')
    .map((item) => ({
      name: item.name,
      required: item.required,
      ...propTypes(item.type),
      ...plainDefault(item)
    }))
}

/**
 * The component among `docs`, those of one file, that the file exports by `named`: the one of
 * that name, or without a name the only one there, for the default export.
 */
export function exportedDoc(
  docs: readonly ComponentDoc[],
  named: string | undefined
): ComponentDoc | undefined {
  if (named !== undefined) return docs.find((doc) => doc.displayName === named)
  return docs.length === 1 ? docs[0] : undefined
}

/** The config file a Vite project type-checks its app with, before the one that only names it. */
const TSCONFIG_NAMES = ['tsconfig.app.json', 'tsconfig.json']

/** Reads the props of a project's components. */
export interface PropsReader {
  /**
   * The props the component `file` exports by `named`, or by default without a name, declares;
   * none where it cannot be read.
   */
  props(file: string, named?: string): Promise<ComponentProp[]>
  /** Forgets what was read: a file of the project changed. */
  changed(): void
}

/**
 * A reader of the props of the components of the project at `root`, type-checked as `tsconfig`
 * says, a path from the root; without it, as the project's own config file does.
 */
export function createPropsReader(root: string, tsconfig?: string): PropsReader {
  const read = new Map<string, ComponentDoc[]>()
  let program: ts.Program | undefined
  let options: ts.CompilerOptions | undefined

  /** The project's compiler options, read once: a change to them takes a new server. */
  function compilerOptions(typescript: typeof ts): ts.CompilerOptions {
    if (options) return options
    const names = tsconfig === undefined ? TSCONFIG_NAMES : [tsconfig]
    const path = names.map((name) => resolve(root, name)).find((each) => existsSync(each))
    const parsed =
      path === undefined
        ? undefined
        : typescript.getParsedCommandLineOfConfigFile(path, undefined, {
            ...typescript.sys,
            onUnRecoverableConfigFileDiagnostic: () => undefined
          })
    options = {
      jsx: typescript.JsxEmit.Preserve,
      ...parsed?.options,
      noEmit: true
    }
    return options
  }

  async function docs(file: string): Promise<ComponentDoc[]> {
    const known = read.get(file)
    if (known) return known
    // Loaded when first asked: a project without TypeScript has neither, and lists no props.
    const [{ default: typescript }, docgen] = await Promise.all([
      import('typescript'),
      import('react-docgen-typescript')
    ])
    const compiler = compilerOptions(typescript)
    // The program before it lends what it parsed of the files that did not change.
    program = typescript.createProgram({
      rootNames: [file],
      options: compiler,
      oldProgram: program
    })
    const current = program
    const parsed = docgen
      .withCompilerOptions(compiler, {
        shouldExtractLiteralValuesFromEnum: true,
        // A union that may also be empty, as `'sm' | 'lg' | null`, still names its values.
        shouldExtractValuesFromUnion: true,
        shouldRemoveUndefinedFromOptional: true,
        // What an element or a library takes, as every attribute of a button, is not the
        // component's own to list.
        propFilter: (prop) => !prop.parent?.fileName.includes('node_modules')
      })
      .parseWithProgramProvider([file], () => current)
    read.set(file, parsed)
    return parsed
  }

  return {
    async props(file, named) {
      try {
        const doc = exportedDoc(await docs(file), named)
        return doc ? docProps(doc) : []
      } catch {
        return []
      }
    },
    changed() {
      read.clear()
    }
  }
}
