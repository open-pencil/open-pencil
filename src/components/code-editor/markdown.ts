import {
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource
} from '@codemirror/autocomplete'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { LanguageDescription } from '@codemirror/language'
import type { Extension } from '@codemirror/state'

/**
 * The languages fenced code in Markdown is highlighted in, by the name or alias after its fence,
 * loaded the first time a block names one. They are the languages the app's code editors know.
 */
export const CODE_LANGUAGES = [
  LanguageDescription.of({
    name: 'TypeScript',
    alias: ['ts', 'typescript', 'js', 'javascript', 'mjs', 'cjs'],
    // Without JSX, so `<number>value` reads as a type assertion.
    load: async () => (await import('@codemirror/lang-javascript')).javascript({ typescript: true })
  }),
  LanguageDescription.of({
    name: 'TSX',
    alias: ['tsx', 'jsx'],
    load: async () =>
      (await import('@codemirror/lang-javascript')).javascript({ jsx: true, typescript: true })
  }),
  LanguageDescription.of({
    name: 'CSS',
    alias: ['css'],
    load: async () => (await import('@codemirror/lang-css')).css()
  }),
  LanguageDescription.of({
    name: 'HTML',
    alias: ['html', 'vue', 'svg', 'xml'],
    load: async () => (await import('@codemirror/lang-html')).html()
  }),
  LanguageDescription.of({
    name: 'JSON',
    alias: ['json', 'jsonc'],
    load: async () => (await import('@codemirror/lang-json')).json()
  })
]

/**
 * Markdown as a spec is written in, GitHub's flavour with strikethrough, tables, and task lists,
 * its fenced code highlighted in the code's language.
 */
export function specMarkdown(): Extension {
  return markdown({ base: markdownLanguage, codeLanguages: CODE_LANGUAGES })
}

/** A name a spec's Markdown can complete, with what the completion list says about it. */
export interface SpecMarkdownName {
  label: string
  detail?: string
}

/** The names a spec's Markdown refers to, read from the document when completion opens. */
export interface SpecMarkdownNames {
  /** Components an `::instance` block names in `component="…"`. */
  components: readonly SpecMarkdownName[]
  /** Variables a `:token` names in `name="…"`. */
  variables: readonly SpecMarkdownName[]
  /** Collections a `::tokens` block names in `collection="…"`. */
  collections: readonly SpecMarkdownName[]
}

/** The block components a spec draws, completed after `::` at the start of a line. */
const BLOCK_COMPONENTS: readonly Completion[] = [
  snippetCompletion('instance{component="#{component}"}\n::', {
    label: 'instance',
    detail: 'component instance',
    type: 'class'
  }),
  snippetCompletion('tokens{collection="#{collection}"}\n::', {
    label: 'tokens',
    detail: 'variables by mode',
    type: 'class'
  })
]

/** A token in the words, completed after a `:` that starts a word. */
const INLINE_COMPONENTS: readonly Completion[] = [
  snippetCompletion(':token{name="#{name}"}', {
    label: ':token',
    detail: "a variable's value",
    type: 'variable'
  })
]

/** Each name and alias a fence can open code with, as `CODE_LANGUAGES` reads them. */
const FENCE_LANGUAGES: readonly Completion[] = CODE_LANGUAGES.flatMap((language) =>
  language.alias.map((alias) => ({ label: alias, detail: language.name, type: 'type' }))
)

/** Which names each quoted attribute completes, and how the list marks them. */
const NAMED_LISTS: Record<string, [keyof SpecMarkdownNames, string]> = {
  component: ['components', 'class'],
  collection: ['collections', 'namespace']
}

/** The names a quoted attribute completes, from what is typed in its quotes so far. */
function named(
  context: CompletionContext,
  typed: string,
  list: readonly SpecMarkdownName[],
  type: string
): CompletionResult {
  return listed(
    context,
    typed.length,
    list.map((name) => ({ ...name, type }))
  )
}

/** A completion list starting `length` characters before the caret, kept while a word is typed. */
function listed(
  context: CompletionContext,
  length: number,
  options: readonly Completion[]
): CompletionResult {
  return { from: context.pos - length, options: [...options], validFor: /^[\w./ -]*$/ }
}

/**
 * Completes a spec's Markdown: the block components after `::`, a `:token` in the words, the
 * components, variables, and collections they name, and the languages a code fence opens with.
 */
export function specMarkdownCompletion(names: () => SpecMarkdownNames): CompletionSource {
  return (context) => {
    const line = context.state.doc.lineAt(context.pos)
    const before = line.text.slice(0, context.pos - line.from)
    const block = /^\s*::([\w-]*)$/.exec(before)
    if (block) return listed(context, block[1].length, BLOCK_COMPONENTS)
    const fence = /^\s*```([\w-]*)$/.exec(before)
    if (fence) return listed(context, fence[1].length, FENCE_LANGUAGES)
    const attribute = /\b(component|collection)="([^"]*)$/.exec(before)
    if (attribute) {
      const [list, type] = NAMED_LISTS[attribute[1]]
      return named(context, attribute[2], names()[list], type)
    }
    const token = /:token\{name="([^"]*)$/.exec(before)
    if (token) return named(context, token[1], names().variables, 'variable')
    const inline = /(?:^|[\s([])(:[a-z]*)$/.exec(before)
    if (inline) return listed(context, inline[1].length, INLINE_COMPONENTS)
    return null
  }
}
