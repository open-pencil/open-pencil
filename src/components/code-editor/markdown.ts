import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { LanguageDescription } from '@codemirror/language'
import type { Extension } from '@codemirror/state'

/**
 * The languages fenced code in Markdown is highlighted in, by the name or alias after its fence,
 * loaded the first time a block names one. They are the languages the app's code editors know.
 */
const CODE_LANGUAGES = [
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
