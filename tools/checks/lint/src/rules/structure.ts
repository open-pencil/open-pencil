import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { inlineImportSource, normalizedFilename } from '#lint/support/context.ts'
import { createProgramFilenameRule } from '#lint/support/factories.ts'
import type { RuleDefinition } from '#lint/support/types.ts'
import type {
  ArrayExpression,
  ArrayExpressionElement,
  Program,
  PropertyKey
} from '@oxc-project/types'
import type { TSESTree } from '@typescript-eslint/utils'
import { compact, once } from 'es-toolkit'
import { Visitor, parseSync } from 'oxc-parser'

function isPascalCaseName(name: string): boolean {
  return /^[A-Z][A-Za-z0-9]*$/.test(name)
}

function isKebabOrLowercaseName(name: string): boolean {
  return /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name)
}

const vueComponentFilePascalCase = {
  meta: {
    docs: {
      description: 'Require Vue component files to use PascalCase names'
    }
  },
  create(context) {
    const file = normalizedFilename(context)
    if (!file.endsWith('.vue')) return {}

    return {
      Program(node) {
        const basename =
          file
            .split('/')
            .at(-1)
            ?.replace(/\.vue$/, '') ?? ''
        if (isPascalCaseName(basename)) return
        context.report({
          node,
          message: 'Vue component files must use PascalCase names.'
        })
      }
    }
  }
} satisfies RuleDefinition

const componentNamespaceCasing = {
  meta: {
    docs: {
      description: 'Require component namespace folders to use the project casing convention'
    }
  },
  create(context) {
    const file = normalizedFilename(context)

    return {
      Program(node) {
        const primitiveMatch = file.match(/\/packages\/vue\/src\/primitives\/([^/]+)/)
        if (primitiveMatch && !isPascalCaseName(primitiveMatch[1])) {
          context.report({
            node,
            message: `Vue primitive namespace folder '${primitiveMatch[1]}' must use PascalCase.`
          })
          return
        }

        const componentMatch = file.match(/\/src\/components\/(.+)$/)
        if (!componentMatch) return

        const parts = componentMatch[1].split('/')
        const first = parts[0]
        const second = parts[1]

        if (parts.length > 1 && !isPascalCaseName(first) && !isKebabOrLowercaseName(first)) {
          context.report({
            node,
            message: `Component namespace folder '${first}' must use PascalCase or kebab-case.`
          })
          return
        }

        if (
          parts.length > 2 &&
          (first === 'chat' || first === 'properties') &&
          second !== undefined &&
          !isPascalCaseName(second) &&
          !isKebabOrLowercaseName(second)
        ) {
          context.report({
            node,
            message: `Nested component namespace folder '${first}/${second}' must use PascalCase or kebab-case.`
          })
        }
      }
    }
  }
} satisfies RuleDefinition

const nonComponentSourceDirectoriesKebabCase = {
  meta: {
    docs: {
      description: 'Require non-component source directories to use lowercase or kebab-case names'
    }
  },
  create(context) {
    const file = normalizedFilename(context)

    const roots = [
      '/src/app/',
      '/packages/core/src/',
      '/packages/cli/src/',
      '/packages/mcp/src/',
      '/packages/vue/src/canvas/',
      '/packages/vue/src/controls/',
      '/packages/vue/src/document/',
      '/packages/vue/src/editor/',
      '/packages/vue/src/i18n/',
      '/packages/vue/src/internal/',
      '/packages/vue/src/shared/',
      '/packages/vue/src/variables/'
    ]

    const root = roots
      .filter((candidate) => file.includes(candidate))
      .sort((left, right) => right.length - left.length)[0]
    if (!root) return {}

    return {
      Program(node) {
        const relativePath = file.slice(file.indexOf(root) + root.length)
        const directories = relativePath.split('/').slice(0, -1)
        const invalid = directories.find((part) => !isKebabOrLowercaseName(part))
        if (!invalid) return
        context.report({
          node,
          message: `Non-component source directory '${invalid}' must use lowercase or kebab-case.`
        })
      }
    }
  }
} satisfies RuleDefinition

const noComponentRootSiblingFolder = {
  meta: {
    docs: {
      description: 'Disallow multi-file component roots beside their namespace folder'
    }
  },
  create(context) {
    const file = normalizedFilename(context)
    const match = file.match(/\/src\/components\/(?:chat\/|properties\/)?([A-Z][A-Za-z0-9]*)\.vue$/)
    if (!match) return {}

    return {
      Program(node) {
        const dir = file.replace(/\.vue$/, '')
        if (!existsSync(dir)) return
        context.report({
          node,
          message: `Move '${match[1]}.vue' inside its '${match[1]}/' component namespace folder.`
        })
      }
    }
  }
} satisfies RuleDefinition

const noTopLevelPrefixedTestFiles = createProgramFilenameRule({
  description: 'Disallow top-level test files that encode domains as filename prefixes',
  check(file) {
    const match = file.match(/\/tests\/(engine|e2e)\/([^/]+-[^/]+\.(?:test|spec)\.ts)$/)
    if (!match) return false
    return `Move '${match[2]}' under a domain folder instead of encoding the domain as a filename prefix.`
  }
})

const noFlatKiwiModules = createProgramFilenameRule({
  description: 'Disallow flat top-level Kiwi modules — group code under Kiwi subdomains',
  check(file) {
    const marker = '/packages/core/src/kiwi/'
    const start = file.indexOf(marker)
    if (start === -1) return false

    const relativePath = file.slice(start + marker.length)
    if (relativePath.includes('/') || relativePath === 'index.ts') return false

    return 'Move Kiwi modules under binary/, fig/, node-change/, instance-overrides/, or kiwi-schema/ instead of adding flat top-level files.'
  }
})

function isNamed(key: PropertyKey, name: string): boolean {
  return key.type === 'Identifier' && key.name === name
}

/** The `order` list of the first sort in `storySorts`, wherever the main config sets it. */
function storySortOrder(program: Program): ArrayExpression | null {
  let order: ArrayExpression | null = null
  new Visitor({
    Property(property) {
      if (!isNamed(property.key, 'storySorts') || property.value.type !== 'ArrayExpression') return
      const [sort] = property.value.elements
      if (sort?.type !== 'ObjectExpression') return
      for (const entry of sort.properties) {
        if (entry.type !== 'Property' || !isNamed(entry.key, 'order')) continue
        if (entry.value.type === 'ArrayExpression') order = entry.value
      }
    }
  }).visit(program)
  return order
}

const stringValue = (node: ArrayExpressionElement | null): string | null =>
  node?.type === 'Literal' && typeof node.value === 'string' ? node.value : null

/**
 * The Storybook sections whose stories group under named areas, each with its areas, read from
 * the sidebar order in `.storybook/main.ts`: a section's name, then the list of its areas. Read once
 * per lint run; a run outside the repository root has no main config and leaves titles alone.
 */
const sidebarAreas = once((): Map<string, Set<string>> => {
  const areas = new Map<string, Set<string>>()
  const path = resolve('.storybook/main.ts')
  if (!existsSync(path)) return areas
  const { program, errors } = parseSync('main.ts', readFileSync(path, 'utf8'))
  const order = errors.length === 0 ? storySortOrder(program) : null
  order?.elements.forEach((element, index) => {
    const section = stringValue(element)
    const next = order.elements[index + 1]
    if (section === null || next?.type !== 'ArrayExpression') return
    areas.set(section, new Set(compact(next.elements.map(stringValue))))
  })
  return areas
})

/** Short words Title Case leaves lowercase inside a name, as in "Report a Shared File". */
const TITLE_CASE_MINOR_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'for',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with'
])

function isTitleCase(segment: string): boolean {
  return segment
    .split(' ')
    .every(
      (word, index) => /^[A-Z0-9]/.test(word) || (index > 0 && TITLE_CASE_MINOR_WORDS.has(word))
    )
}

const storyTitles = {
  meta: {
    docs: {
      description:
        'Require Design System and App story titles to name a listed family or area, then the component, in Title Case'
    }
  },
  create(context) {
    const file = normalizedFilename(context)
    if (!file.endsWith('.stories.ts')) return {}
    const sections = sidebarAreas()

    function check(object: TSESTree.ObjectExpression) {
      for (const node of object.properties) {
        if (node.type !== 'Property' || node.key.type !== 'Identifier') continue
        if (node.key.name !== 'title') continue
        if (node.value.type !== 'Literal' || typeof node.value.value !== 'string') continue
        const [section = '', area, ...rest] = node.value.value.split('/')
        const areas = sections.get(section)
        if (!areas) continue
        let message: string | null = null
        if (area === undefined || rest.length === 0) {
          message = `'${node.value.value}' needs an area and a component: '${section}/<Area>/<Component>'.`
        } else if (!areas.has(area)) {
          message = `'${area}' is not one of the ${section} areas listed in the sidebar: use one of ${[...areas].join(', ')}, or add it to the sidebar order in .storybook/main.ts.`
        } else if (!node.value.value.split('/').every(isTitleCase)) {
          message = `'${node.value.value}' must be in Title Case.`
        }
        if (message) context.report({ node: node.value, message })
      }
    }

    return {
      // The CSF metadata: the object `preview.meta()` takes, also after `preview.type<…>()`.
      CallExpression(node) {
        const [metadata] = node.arguments
        if (node.callee.type !== 'MemberExpression' || node.callee.property.type !== 'Identifier') {
          return
        }
        if (node.callee.property.name !== 'meta' || metadata?.type !== 'ObjectExpression') return
        check(metadata)
      }
    }
  }
} satisfies RuleDefinition

/** Whether `node` calls a `story` method, as `meta.story(…)` and `meta.type<…>().story(…)` do. */
function isStoryCall(node: TSESTree.Node | null): boolean {
  return (
    node?.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'story'
  )
}

/** Whether `node` declares types only, with no runtime value: a namespace may hold just types. */
function isTypeOnly(node: TSESTree.Node): boolean {
  switch (node.type) {
    case 'TSTypeAliasDeclaration':
    case 'TSInterfaceDeclaration':
      return true
    case 'ExportNamedDeclaration':
      return node.exportKind === 'type' || (node.declaration ? isTypeOnly(node.declaration) : false)
    case 'TSModuleDeclaration':
      return (
        node.declare || (node.body?.type === 'TSModuleBlock' && node.body.body.every(isTypeOnly))
      )
    default:
      return false
  }
}

const storyExports = {
  meta: {
    docs: {
      description:
        "Require every export of a story file to be a `meta.story(...)` call, the only form Storybook's CSF 4 indexer finds"
    }
  },
  create(context) {
    if (!normalizedFilename(context).endsWith('.stories.ts')) return {}
    const report = (node: TSESTree.Node) =>
      context.report({
        node,
        message:
          'Storybook indexes only stories exported as `meta.story(...)`: have the helper return the annotations and wrap the call, `export const Name = meta.story(helper(...))`.'
      })
    return {
      ExportNamedDeclaration(node) {
        // Only the module's own exports reach Storybook, not those inside a namespace.
        if (node.parent.type !== 'Program' || node.exportKind === 'type') return
        const { declaration } = node
        if (declaration?.type === 'VariableDeclaration') {
          for (const declarator of declaration.declarations) {
            if (!isStoryCall(declarator.init)) report(declarator)
          }
        } else if (declaration) {
          // Types have no runtime value; a function, class, enum, or namespace of values is no story.
          if (!isTypeOnly(declaration)) report(declaration)
        } else {
          // `export { Name }` and re-exports hide the call from the indexer.
          for (const specifier of node.specifiers) {
            if (specifier.exportKind !== 'type') report(specifier)
          }
        }
      }
    }
  }
} satisfies RuleDefinition

export {
  vueComponentFilePascalCase,
  componentNamespaceCasing,
  nonComponentSourceDirectoriesKebabCase,
  noComponentRootSiblingFolder,
  noTopLevelPrefixedTestFiles,
  noFlatKiwiModules,
  storyExports,
  storyTitles
}

const SPEC_PAGE_OPENERS = new Set(['newPage', 'newContext'])
const SPEC_FIXTURE_VALUES = new Set(['test', 'expect'])

const TIMER_GLOBALS = new Set(['globalThis', 'window', 'self'])

/** Whether `callee` is the global `setTimeout`, called bare or on the global object. */
function isSetTimeout(callee: TSESTree.Expression): boolean {
  if (callee.type === 'Identifier') return callee.name === 'setTimeout'
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    TIMER_GLOBALS.has(callee.object.name) &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'setTimeout'
  )
}

type FunctionNode =
  | TSESTree.ArrowFunctionExpression
  | TSESTree.FunctionExpression
  | TSESTree.FunctionDeclaration

function isFunction(node: TSESTree.Node | null | undefined): node is FunctionNode {
  return (
    node?.type === 'ArrowFunctionExpression' ||
    node?.type === 'FunctionExpression' ||
    node?.type === 'FunctionDeclaration'
  )
}

/** The function `node` runs in directly, past blocks and expressions but not nested functions. */
function enclosingFunction(node: TSESTree.Node): FunctionNode | undefined {
  for (let current = node.parent; current; current = current.parent) {
    if (isFunction(current)) return current
  }
  return undefined
}

/** Whether `node` calls one of `names`, anywhere inside it. */
function callsAny(node: TSESTree.Node, names: ReadonlySet<string>): boolean {
  if (node.type === 'CallExpression' && node.callee.type === 'Identifier') {
    if (names.has(node.callee.name)) return true
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent') continue
    const children: unknown[] = Array.isArray(value) ? value : [value]
    for (const child of children) {
      if (isNode(child) && callsAny(child, names)) return true
    }
  }
  return false
}

function isNode(value: unknown): value is TSESTree.Node {
  return typeof value === 'object' && value !== null && 'type' in value
}

/**
 * The names that settle the promise a `new Promise` executor makes: its parameters, the constants
 * it names them by, and the functions it declares that call them.
 */
function promiseSettlers(executor: FunctionNode): Set<string> {
  const settlers = new Set<string>()
  for (const param of executor.params) if (param.type === 'Identifier') settlers.add(param.name)
  if (executor.body.type !== 'BlockStatement') return settlers
  for (const statement of executor.body.body) {
    if (statement.type === 'FunctionDeclaration' && statement.id) {
      if (callsAny(statement.body, settlers)) settlers.add(statement.id.name)
    } else if (statement.type === 'VariableDeclaration') {
      for (const { id, init } of statement.declarations) {
        if (id.type !== 'Identifier' || !init) continue
        const settles =
          (init.type === 'Identifier' && settlers.has(init.name)) ||
          (isFunction(init) && callsAny(init.body, settlers))
        if (settles) settlers.add(id.name)
      }
    }
  }
  return settlers
}

/**
 * A delayed timer a `new Promise` executor starts itself to settle its promise, however it
 * reaches the resolver: `setTimeout(resolve, ms)`, an arrow, an alias, or a function the executor
 * declares. A zero-delay yield is allowed, and so is a timer that settles nothing, such as a
 * watchdog, or that another function starts.
 */
function isPromiseSleep(node: TSESTree.CallExpression): boolean {
  if (!isSetTimeout(node.callee)) return false
  const [callback, delay] = node.arguments
  if (!callback || !delay || (delay.type === 'Literal' && delay.value === 0)) return false
  const executor = enclosingFunction(node)
  const created = executor?.parent
  if (
    !executor ||
    created?.type !== 'NewExpression' ||
    created.callee.type !== 'Identifier' ||
    created.callee.name !== 'Promise' ||
    created.arguments[0] !== executor
  ) {
    return false
  }
  const settlers = promiseSettlers(executor)
  return callback.type === 'Identifier'
    ? settlers.has(callback.name)
    : isFunction(callback) && callsAny(callback.body, settlers)
}

/**
 * Browser specs share one setup, `tests/e2e/fixtures.ts`: `test` and `expect` come from it, a
 * page or context a spec keeps of its own opens through its `openPage` or `openContext`, and a
 * module loads in the page through the browser test registry, which the bundled build serves;
 * the development server's paths, such as `/src/…`, exist only on that server. A spec waits for
 * what it checks, or moves the page's clock, instead of sleeping: a fixed pause guesses how long
 * the editor takes, which a busy machine outlasts. The live Figma helper is exempt, since the
 * test cannot observe Figma's canvas.
 */
export const browserSpecsUseFixtures: RuleDefinition = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Keep browser specs on the shared fixtures and the in-page module registry'
    },
    schema: []
  },
  create(context) {
    const file = normalizedFilename(context)
    if (!/\/tests\/(e2e|helpers)\//.test(file)) return {}
    if (
      /\/tests\/e2e\/(native|storybook)\//.test(file) ||
      file.endsWith('/tests/e2e/fixtures.ts')
    ) {
      return {}
    }
    const mayPause = file.endsWith('/tests/helpers/figma.ts')
    const isSpec = /\/tests\/e2e\//.test(file)
    return {
      ImportDeclaration(node) {
        if (node.source.value !== '@playwright/test' || node.importKind === 'type') return
        for (const specifier of node.specifiers) {
          if (specifier.type !== 'ImportSpecifier' || specifier.importKind === 'type') continue
          const name =
            specifier.imported.type === 'Identifier'
              ? specifier.imported.name
              : specifier.imported.value
          if (!SPEC_FIXTURE_VALUES.has(name)) continue
          context.report({
            node: specifier,
            message: `Import \`${name}\` from '#tests/e2e/fixtures', which every browser spec shares.`
          })
        }
      },
      CallExpression(node) {
        const { callee } = node
        if (isSpec && isPromiseSleep(node)) {
          context.report({
            node,
            message:
              "Wait for the state the test checks, or move the page's clock (`page.clock.runFor`), instead of sleeping."
          })
          return
        }
        if (
          !mayPause &&
          callee.type === 'MemberExpression' &&
          callee.property.type === 'Identifier' &&
          callee.property.name === 'waitForTimeout'
        ) {
          context.report({
            node,
            message:
              "Wait for the state the test checks, or move the page's clock (`page.clock.runFor`), instead of sleeping."
          })
          return
        }
        if (
          callee.type !== 'MemberExpression' ||
          callee.object.type !== 'Identifier' ||
          callee.object.name !== 'browser' ||
          callee.property.type !== 'Identifier' ||
          !SPEC_PAGE_OPENERS.has(callee.property.name)
        ) {
          return
        }
        context.report({
          node,
          message:
            "Open the spec's own page or context with `openPage` or `openContext` from '#tests/e2e/fixtures'."
        })
      },
      ImportExpression(node) {
        const source = inlineImportSource(node)
        if (!source?.startsWith('/')) return
        context.report({
          node,
          message: `Load '${source}' with \`pageModule\` (tests/helpers/runner/browser/handle.ts); development server paths are not served to the browser tests.`
        })
      }
    }
  }
}
