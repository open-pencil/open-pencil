/**
 * Reads the props a React component's TypeScript types declare, for a dev server to answer its
 * host page with. Only a project that has TypeScript installed is read; any other declares none.
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { isEmptyObject, omitBy, uniq } from 'es-toolkit'
import type { ComponentDoc, PropItem } from 'react-docgen-typescript'
import type ts from 'typescript'
import * as v from 'valibot'

import {
  codePropOptionSchema,
  codePropEditorSchema,
  DEFAULT_CODE_EXPORT,
  type CodeComponentProp,
  type CodePropOption,
  type CodePropPresentation
} from '@open-pencil/scene-graph/code-components'

import { PROP_TYPE_CONSTRUCTORS } from '../schema'

const CONSTRUCTORS: Partial<Record<string, string>> = PROP_TYPE_CONSTRUCTORS

const literalSchema = v.pipe(v.string(), v.parseJson(), codePropOptionSchema)

/** The types a union names, as the parser lists them, which it types as anything. */
const unionMembersSchema = v.array(v.object({ value: v.string() }))

/** A default the parser read as a value of its own. */
const literalDefaultSchema = v.object({ value: codePropOptionSchema })

/** A literal as a type writes it, such as `"sm"` or `2`, as its value; nothing for any other. */
function literal(text: string): CodePropOption | undefined {
  const read = v.safeParse(literalSchema, text)
  return read.success ? read.output : undefined
}

/** How a type writes that a prop may also be left empty, which is no value to pick. */
const EMPTY_VALUES: ReadonlySet<string> = new Set(['null', 'undefined'])

/** Each type a union names, as it is written, or the one type of any other. */
function writtenMembers(type: PropItem['type']): string[] {
  const members = v.safeParse(unionMembersSchema, type.value)
  if (type.name !== 'enum' || !members.success) return [type.name]
  return members.output.map((each) => each.value).filter((value) => !EMPTY_VALUES.has(value))
}

/** The constructor of the values of the type named `type`, such as `string`. */
function constructorOf(type: string): string | undefined {
  return Object.hasOwn(CONSTRUCTORS, type) ? CONSTRUCTORS[type] : undefined
}

/** The constructor of a primitive type's values, or of a literal; nothing for any other type. */
function primitiveConstructor(written: string): string | undefined {
  return constructorOf(written) ?? constructorOf(typeof literal(written))
}

/** How the editor reads a prop's type: the constructors of its values, and the values it names. */
function propTypes(type: PropItem['type']): Pick<CodeComponentProp, 'types' | 'options'> {
  const members = writtenMembers(type)
  const primitives = members.map(primitiveConstructor)
  if (members.length > 0 && primitives.every((each) => each !== undefined)) {
    const types = uniq(primitives)
    const options = members.map(literal)
    if (!options.every((option) => option !== undefined)) return { types }
    // A boolean is a union of its two values, and is toggled rather than picked.
    const toggled = types.length === 1 && types[0] === 'Boolean' && options.length === 2
    return toggled ? { types } : { types, options }
  }
  // A union is named by how it is written, which says what it is where its values do not.
  const raw = typeof type.raw === 'string' ? type.raw : type.name
  const written = members.length === 1 ? members[0] : raw
  if (members.length === 1 && written.startsWith('{') && written.endsWith('}')) {
    return { types: ['Object'] }
  }
  if (written.includes('=>')) return { types: ['Function'] }
  return { types: written.endsWith('[]') ? ['Array'] : [] }
}

/**
 * A default a document can keep: a literal the component's parameters give the prop, of a type
 * the prop takes. Any other default is read as the text it is written with, which is no value:
 * an array's, as `['a']`, would be edited as that text.
 */
function plainDefault(
  item: PropItem,
  { types, options }: Pick<CodeComponentProp, 'types' | 'options'>
): Pick<CodeComponentProp, 'default'> {
  const read = v.safeParse(literalDefaultSchema, item.defaultValue)
  if (!read.success) return {}
  const { value } = read.output
  const taken = options
    ? options.includes(value)
    : types.some((type) => type === constructorOf(typeof value))
  return taken ? { default: value } : {}
}

/** A line of a comment that starts a tag, such as `@min 0`: its name, then what it says. */
const TAG_LINE = /^@(\w+)\s*(.*)$/

/** What each tag of a comment says, by its name, once for each time it is written. */
function commentTags(comment: string): { text: string; tags: Map<string, string[]> } {
  const text: string[] = []
  const tags = new Map<string, string[]>()
  for (const line of comment.split('\n')) {
    const tag = TAG_LINE.exec(line.trim())
    if (tag) tags.set(tag[1], [...(tags.get(tag[1]) ?? []), tag[2].trim()])
    // What follows a tag belongs to it, and is no part of what the comment says of the prop.
    else if (tags.size === 0) text.push(line)
  }
  return { text: text.join('\n').trim(), tags }
}

/** An option and then its name: the option bare, or in quotes where it has spaces. */
const OPTION_NAME = /^(?:"([^"]*)"|'([^']*)'|(\S+))\s+(.+)$/

/** The names a comment gives options, each written as the option and then its name. */
function optionLabels(written: readonly string[]): Record<string, string> {
  const labels: Record<string, string> = {}
  for (const each of written) {
    const named = OPTION_NAME.exec(each)
    const option = named?.[1] ?? named?.[2] ?? named?.[3]
    if (named && option) labels[option] = named[4]
  }
  return labels
}

/** The number `text` writes, or nothing for text that writes none. */
function writtenNumber(text: string | undefined): number | undefined {
  const value = text === undefined || text === '' ? Number.NaN : Number(text)
  return Number.isFinite(value) ? value : undefined
}

/**
 * How the comment written before a prop says to show and edit it: its text is the prop's
 * description, and its tags name a control, a label, a placeholder, a number's range, step and
 * unit, and its options. A tag that says nothing the editor reads, such as a control it has
 * none of or a number that is none, is left out.
 */
function presentation(comment: string): CodePropPresentation {
  const { text, tags } = commentTags(comment)
  const said = (name: string) => tags.get(name)?.at(-1) || undefined
  const control = v.safeParse(codePropEditorSchema, said('control'))
  const labels = optionLabels(tags.get('option') ?? [])
  return omitBy(
    {
      control: control.success ? control.output : undefined,
      label: said('label'),
      description: text || undefined,
      placeholder: said('placeholder'),
      min: writtenNumber(said('min')),
      max: writtenNumber(said('max')),
      step: writtenNumber(said('step')),
      unit: said('unit'),
      optionLabels: isEmptyObject(labels) ? undefined : labels
    },
    (value) => value === undefined
  )
}

/** The props `doc` describes, but `children`, which a React component takes as its slot. */
export function docProps(doc: Pick<ComponentDoc, 'props'>): CodeComponentProp[] {
  return Object.values(doc.props)
    .filter((item) => item.name !== 'children')
    .map((item) => {
      const types = propTypes(item.type)
      return {
        ...presentation(item.description),
        name: item.name,
        required: item.required,
        ...types,
        ...plainDefault(item, types)
      }
    })
}

/** The components of one file, and what each name the file exports stands for. */
interface FileDocs {
  docs: readonly ComponentDoc[]
  /**
   * What each export is, past any name it is exported under: `export { Label as Caption }`. Then
   * what it wraps, outermost first: `memo(Label)`.
   */
  exported: ReadonlyMap<string, readonly ts.Symbol[]>
}

/**
 * The component of a file that the file exports by `named`, or by default without a name: the
 * one read from that export, whatever the component calls itself, or the one that export
 * stands for or wraps, since a component exported twice is read once.
 */
export function exportedDoc(
  { docs, exported }: FileDocs,
  named: string | undefined
): ComponentDoc | undefined {
  const name = named ?? DEFAULT_CODE_EXPORT
  const read = docs.find((doc) => doc.rootExpression?.getName() === name)
  if (read) return read
  for (const meant of exported.get(name) ?? []) {
    // The parser names what `forwardRef` makes by its type, so its export tells what it is.
    const found = docs.find(
      (doc) =>
        doc.expression === meant || exported.get(doc.rootExpression?.getName() ?? '')?.[0] === meant
    )
    if (found) return found
  }
  return undefined
}

/** What each name `file` exports stands for and wraps, as `program` resolves it. */
function exportedSymbols(
  typescript: typeof ts,
  program: ts.Program,
  file: string
): Map<string, ts.Symbol[]> {
  const checker = program.getTypeChecker()
  const unaliased = (symbol: ts.Symbol) =>
    symbol.flags & typescript.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol

  /** The component a call such as `memo(Label)` is made of, where `symbol` is one. */
  function wrappedBy(symbol: ts.Symbol): ts.Symbol | undefined {
    const declaration = symbol.declarations?.at(0)
    if (declaration === undefined) return undefined
    let made: ts.Expression | undefined
    if (typescript.isExportAssignment(declaration)) made = declaration.expression
    else if (typescript.isVariableDeclaration(declaration)) made = declaration.initializer
    let wraps = false
    while (made && typescript.isCallExpression(made)) {
      made = made.arguments.at(0)
      wraps = true
    }
    const inner = wraps && made ? checker.getSymbolAtLocation(made) : undefined
    return inner && unaliased(inner)
  }

  function standsFor(symbol: ts.Symbol): ts.Symbol[] {
    const chain: ts.Symbol[] = []
    let next: ts.Symbol | undefined = unaliased(symbol)
    while (next && !chain.includes(next)) {
      chain.push(next)
      next = wrappedBy(next)
    }
    return chain
  }

  const source = program.getSourceFile(file)
  const module = source && checker.getSymbolAtLocation(source)
  const symbols = module ? checker.getExportsOfModule(module) : []
  return new Map(symbols.map((symbol) => [symbol.getName(), standsFor(symbol)]))
}

/** The config file a Vite project type-checks its app with, before the one that only names it. */
const TSCONFIG_NAMES = ['tsconfig.app.json', 'tsconfig.json']

/** Reads the props of a project's components. */
export interface PropsReader {
  /**
   * The props the component `file` exports by `named`, or by default without a name, declares;
   * none where it cannot be read.
   */
  props(file: string, named?: string): Promise<CodeComponentProp[]>
  /** Forgets what was read: a file of the project changed. */
  changed(): void
}

/**
 * A reader of the props of the components of the project at `root`, type-checked as `tsconfig`
 * says, a path from the root; without it, as the project's own config file does.
 */
export function createPropsReader(root: string, tsconfig?: string): PropsReader {
  const read = new Map<string, FileDocs>()
  let program: ts.Program | undefined
  let options: ts.CompilerOptions | undefined

  /** The project's compiler options, read again once a file of the project changed. */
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

  async function docs(file: string): Promise<FileDocs> {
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
        // Each component says which export it was read from, which is how it is asked for.
        shouldIncludeExpression: true,
        // What an element or a library takes, as every attribute of a button, is not the
        // component's own to list.
        propFilter: (prop) => !prop.parent?.fileName.includes('node_modules')
      })
      .parseWithProgramProvider([file], () => current)
    const found = { docs: parsed, exported: exportedSymbols(typescript, current, file) }
    read.set(file, found)
    return found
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
      // The file may be the config, or one it extends, whatever that is named.
      options = undefined
    }
  }
}
