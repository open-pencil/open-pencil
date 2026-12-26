import { autocompletion } from '@codemirror/autocomplete'
import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { linter, type Diagnostic } from '@codemirror/lint'
import type { Extension } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

import {
  DESIGN_JSX_ELEMENTS,
  DESIGN_JSX_HELPERS,
  DESIGN_JSX_PROPERTIES,
  elementPropsByName,
  slotContentProps
} from '@open-pencil/design-jsx'
import type { MessagesOf } from '@open-pencil/vue/i18n'

const ELEMENTS = DESIGN_JSX_ELEMENTS.map(({ name }) => name)
const PROPS = DESIGN_JSX_PROPERTIES.map(({ name }) => name)
const HELPERS = DESIGN_JSX_HELPERS.map(({ name }) => name)

const BUILTIN_ELEMENTS = new Set(ELEMENTS)
const PROPERTY_SET = new Set(PROPS)
const HELPER_SET = new Set(HELPERS)

function completionType(label: string): 'class' | 'function' | 'property' {
  if (BUILTIN_ELEMENTS.has(label)) return 'class'
  if (HELPER_SET.has(label)) return 'function'
  return 'property'
}

function completeDesignJSX(context: CompletionContext): CompletionResult | null {
  const before = context.matchBefore(/[\w]*$/)
  if (!before || (before.from === before.to && !context.explicit)) return null
  const documentLine = context.state.doc.lineAt(context.pos)
  const line = documentLine.text.slice(0, context.pos - documentLine.from)
  const isInsideTag = line.lastIndexOf('<') > line.lastIndexOf('>')
  const labels = isInsideTag ? [...ELEMENTS, ...PROPS] : HELPERS
  return {
    from: before.from,
    options: labels.map((label) => ({
      label,
      type: completionType(label)
    }))
  }
}

function localComponentNames(view: EditorView): Set<string> {
  const names = new Set<string>()
  const source = view.state.doc.toString()
  for (const match of source.matchAll(/\b(?:const|let|var|function)\s+([A-Z][\w$]*)/g)) {
    const name = match[1]
    if (name) names.add(name)
  }
  return names
}

/** A node of the parsed JSX. */
type SyntaxNode = ReturnType<typeof syntaxTree>['topNode']

/** Props the JSX runtime takes on any element rather than passing them on. */
const RUNTIME_PROPS: ReadonlySet<string> = new Set(['key', 'ref'])

const TAG_NAME_NODES: ReadonlySet<string> = new Set([
  'JSXIdentifier',
  'JSXBuiltin',
  'JSXMemberExpression',
  'JSXNamespacedName'
])

/** The name of the tag an attribute is written on, such as `Connector` or `Switch.Root`. */
function attributeTagName(view: EditorView, attribute: SyntaxNode | null): string | null {
  for (let child = attribute?.parent?.firstChild; child; child = child.nextSibling) {
    if (child.name === 'JSXAttribute') return null
    if (TAG_NAME_NODES.has(child.name)) return view.state.doc.sliceString(child.from, child.to)
  }
  return null
}

/** The nodes that open an element: its tag with its attributes. */
const OPEN_TAG_NODES: ReadonlySet<string> = new Set(['JSXOpenTag', 'JSXSelfClosingTag'])

/** The name of the tag of the element that holds the element an attribute is written on. */
function parentTagName(view: EditorView, attribute: SyntaxNode | null): string | null {
  const tag = attribute?.parent
  // A self-closing tag is its element; an open tag is the first node of one.
  const element = tag?.name === 'JSXSelfClosingTag' ? tag : tag?.parent
  const opening = element?.parent?.firstChild
  if (!opening || !OPEN_TAG_NODES.has(opening.name)) return null
  for (let child = opening.firstChild; child; child = child.nextSibling) {
    if (TAG_NAME_NODES.has(child.name)) return view.state.doc.sliceString(child.from, child.to)
  }
  return null
}

/**
 * Whether the element an attribute is written on takes it, as the renderer checks it: each
 * element its own props, and an instance or a local component whatever it is given.
 */
function knownAttribute(view: EditorView, name: string, attribute: SyntaxNode | null): boolean {
  if (RUNTIME_PROPS.has(name)) return true
  // What an element takes for where it is written, as slot content names its slot.
  const parent = parentTagName(view, attribute)
  if (parent && slotContentProps(parent).includes(name)) return true
  const tag = attributeTagName(view, attribute)
  if (!tag) return PROPERTY_SET.has(name)
  const props = elementPropsByName(tag)
  if (props) return props.has(name)
  // An instance's or a local component's props are its own to name.
  return !/^[a-z]/.test(tag) || PROPERTY_SET.has(name)
}

function semanticDiagnostics(view: EditorView, messages: MessagesOf<'code'>): Diagnostic[] {
  const diagnostics: Diagnostic[] = []
  const knownElements = new Set([...BUILTIN_ELEMENTS, ...localComponentNames(view)])
  const tree = syntaxTree(view.state)
  tree.iterate({
    enter(node) {
      if (node.name !== 'JSXIdentifier') return
      const parentName = node.node.parent?.name
      const name = view.state.doc.sliceString(node.from, node.to)
      if (parentName === 'JSXAttribute' && !knownAttribute(view, name, node.node.parent)) {
        diagnostics.push({
          from: node.from,
          to: node.to,
          severity: 'warning',
          message: messages.unknownProperty({ name })
        })
        return
      }
      if (
        (parentName === 'JSXOpenTag' ||
          parentName === 'JSXSelfClosingTag' ||
          parentName === 'JSXCloseTag') &&
        /^[A-Z]/.test(name) &&
        !knownElements.has(name)
      ) {
        diagnostics.push({
          from: node.from,
          to: node.to,
          severity: 'warning',
          message: messages.unknownElement({ name })
        })
      }
    }
  })
  return diagnostics
}

function syntaxDiagnostics(view: EditorView, messages: MessagesOf<'code'>): Diagnostic[] {
  const errors: Diagnostic[] = []
  const tree = syntaxTree(view.state)
  tree.iterate({
    enter(node) {
      if (node.type.isError) {
        errors.push({
          from: node.from,
          to: Math.max(node.from + 1, node.to),
          severity: 'error',
          message: messages.invalidSyntax
        })
      }
    }
  })
  return errors
}

/** Completion and diagnostics for Design JSX, with the diagnostics worded by `messages`. */
export function designJSXExtensions(messages: MessagesOf<'code'>): Extension[] {
  return [
    autocompletion({ override: [completeDesignJSX] }),
    linter((view) => [...syntaxDiagnostics(view, messages), ...semanticDiagnostics(view, messages)])
  ]
}
