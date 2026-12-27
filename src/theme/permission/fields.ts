/** A tool call's input, each field's name over its value (`PermissionFields.vue`). */
export default {
  slots: {
    root: 'flex flex-col gap-2.5',
    field: 'flex min-w-0 flex-col gap-0.5',
    name: 'text-2xs/4 font-medium wrap-anywhere text-muted',
    text: 'text-xs/4 whitespace-pre-wrap wrap-anywhere text-surface',
    literal: 'font-mono text-2xs/4 text-code-number',
    list: 'flex flex-wrap gap-1',
    item: 'rounded bg-hover px-1.5 py-px text-2xs/4 whitespace-pre-wrap wrap-anywhere text-surface',
    json: 'font-mono text-2xs/4 wrap-anywhere',
    /** Its first row back at its indent; `PermissionFields.vue` pads the rest two characters on. */
    line: 'min-h-4 -indent-[2ch] whitespace-pre-wrap',
    token: ''
  },
  variants: {
    /** The code editor's palette (`src/theme/code/editor.ts`). */
    tone: {
      key: { token: 'text-surface' },
      string: { token: 'text-code-string' },
      literal: { token: 'text-code-number' },
      punctuation: { token: 'text-muted' },
      plain: { token: 'text-surface' }
    }
  }
} as const
