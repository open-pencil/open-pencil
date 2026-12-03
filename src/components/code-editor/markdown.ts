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
    alias: ['ts', 'tsx', 'typescript', 'js', 'jsx', 'javascript', 'mjs'],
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
}

/** The block components a spec draws, completed after `::` at the start of a line. */
const BLOCK_COMPONENTS: readonly Completion[] = [
  snippetCompletion('instance{component="#{component}"}\n::', {
    label: 'instance',
    detail: 'component instance',
    type: 'class'
  })
]

/** Each name and alias a fence can open code with, as `CODE_LANGUAGES` reads them. */
const FENCE_LANGUAGES: readonly Completion[] = CODE_LANGUAGES.flatMap((language) =>
  language.alias.map((alias) => ({ label: alias, detail: language.name, type: 'type' }))
)

/** A completion list starting `length` characters before the caret, kept while a word is typed. */
function listed(
  context: CompletionContext,
  length: number,
  options: readonly Completion[]
): CompletionResult {
  return { from: context.pos - length, options: [...options], validFor: /^[\w./ -]*$/ }
}

/**
 * Completes a spec's Markdown: the block components after `::`, the components an instance block
 * names, and the languages a code fence opens with.
 */
export function specMarkdownCompletion(names: () => SpecMarkdownNames): CompletionSource {
  return (context) => {
    const line = context.state.doc.lineAt(context.pos)
    const before = line.text.slice(0, context.pos - line.from)
    const block = /^\s*::([\w-]*)$/.exec(before)
    if (block) return listed(context, block[1].length, BLOCK_COMPONENTS)
    const fence = /^\s*```([\w-]*)$/.exec(before)
    if (fence) return listed(context, fence[1].length, FENCE_LANGUAGES)
    const component = /\bcomponent="([^"]*)$/.exec(before)
    if (component) {
      const options = names().components.map((name) => ({ ...name, type: 'class' }))
      return listed(context, component[1].length, options)
    }
    return null
  }
}
