import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

export function codeEditorTheme(dark: boolean) {
  return [
    EditorView.theme(
      {
        // Sizes go on the editor alone: tooltips placed in another parent get a wrapper with the
        // theme's classes, which a bare `&` would size too.
        '&.cm-editor': { height: '100%' },
        '&': {
          backgroundColor: 'var(--color-panel)',
          color: 'var(--color-surface)',
          fontSize: '12px'
        },
        '&.cm-focused': { outline: 'none' },
        '.cm-scroller': {
          overflow: 'auto',
          fontFamily: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)',
          lineHeight: '1.65'
        },
        '.cm-content': { padding: '10px 0', caretColor: 'var(--color-primary)' },
        '.cm-line': { padding: '0 8px' },
        '.cm-gutters': {
          backgroundColor: 'var(--color-panel)',
          color: 'var(--color-muted)',
          border: 'none'
        },
        '.cm-lineNumbers .cm-gutterElement': { padding: '0 4px 0 8px', minWidth: '24px' },
        '.cm-foldGutter .cm-gutterElement': { padding: '0 2px' },
        '.cm-activeLine': {
          backgroundColor: 'color-mix(in srgb, var(--color-hover) 45%, transparent)'
        },
        '.cm-activeLineGutter': {
          backgroundColor: 'var(--color-hover)',
          color: 'var(--color-surface)'
        },
        '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--color-primary)' },
        '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
          backgroundColor: 'color-mix(in srgb, var(--color-accent) 22%, transparent)'
        },
        '&.cm-focused .cm-matchingBracket': {
          backgroundColor: 'var(--color-hover)',
          outline: '1px solid var(--color-border)'
        },
        '.cm-tooltip, .cm-panels': {
          backgroundColor: 'var(--color-panel)',
          color: 'var(--color-surface)',
          border: '1px solid var(--color-border)'
        },
        '.cm-tooltip': { borderRadius: '6px', overflow: 'hidden' },
        // The completion list's info sits outside it, so the list rounds its own corners instead.
        '.cm-tooltip.cm-tooltip-autocomplete': { overflow: 'visible' },
        '.cm-tooltip-autocomplete > ul': { borderRadius: '6px' },
        // A tooltip's template code in the editor's font, and what it means in the interface's.
        '.cm-tooltip-hover': { padding: '4px 8px', maxWidth: '24rem' },
        // Narrow enough to sit beside the completion list in a dialog: with no room beside it,
        // CodeMirror lays the info over the options below the selected one.
        '.cm-completionInfo > div': { maxWidth: '16rem' },
        '.cm-tooltip-hover code, .cm-completionInfo code': {
          fontFamily: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)'
        },
        '.cm-tooltip-hover p, .cm-completionInfo p': {
          margin: '2px 0 0',
          color: 'var(--color-muted)'
        },
        '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
          backgroundColor: 'var(--color-hover)',
          color: 'var(--color-surface)'
        },
        '.cm-searchMatch': {
          backgroundColor: 'color-mix(in srgb, var(--color-accent) 20%, transparent)',
          outline: '1px solid var(--color-accent)'
        },
        '.cm-searchMatch.cm-searchMatch-selected': {
          backgroundColor: 'color-mix(in srgb, var(--color-accent) 35%, transparent)'
        },
        // The merge view's own deletion red is too strong for syntax colors to read on.
        '.cm-deletedChunk .cm-deletedText': {
          backgroundColor: 'color-mix(in srgb, var(--color-error) 8%, transparent)'
        },
        '.cm-textfield, .cm-button': {
          background: 'var(--color-input)',
          color: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '4px',
          font: 'inherit'
        }
      },
      { dark }
    ),
    syntaxHighlighting(
      HighlightStyle.define([
        { tag: tags.keyword, color: 'var(--color-code-keyword)' },
        { tag: [tags.tagName, tags.typeName, tags.className], color: 'var(--color-code-tag)' },
        { tag: [tags.string, tags.attributeValue], color: 'var(--color-code-string)' },
        { tag: [tags.number, tags.bool, tags.null], color: 'var(--color-code-number)' },
        { tag: tags.comment, color: 'var(--color-code-comment)', fontStyle: 'italic' },
        {
          tag: [tags.attributeName, tags.propertyName, tags.variableName],
          color: 'var(--color-surface)'
        },
        { tag: [tags.punctuation, tags.operator], color: 'var(--color-muted)' },
        // Markdown: what its marks do to the words, and the marks themselves muted.
        { tag: tags.heading, color: 'var(--color-code-keyword)', fontWeight: '600' },
        { tag: tags.strong, fontWeight: '600' },
        { tag: tags.emphasis, fontStyle: 'italic' },
        { tag: tags.strikethrough, textDecoration: 'line-through' },
        { tag: [tags.link, tags.url], color: 'var(--color-code-tag)' },
        { tag: tags.monospace, color: 'var(--color-code-string)' },
        { tag: tags.quote, color: 'var(--color-muted)', fontStyle: 'italic' },
        { tag: [tags.processingInstruction, tags.contentSeparator], color: 'var(--color-muted)' }
      ])
    )
  ]
}

/** Compact read-only code in chat tool calls, layered over `codeEditorTheme`. */
/** For a viewer that fills its container rather than stopping at the 16rem cap. */
export const codeViewerFillTheme = EditorView.theme({
  '&.cm-editor': { maxHeight: 'none', height: '100%' }
})

export const codeViewerTheme = EditorView.theme({
  '&.cm-editor': { maxHeight: '16rem' },
  '&': { fontSize: '10.5px', backgroundColor: 'var(--color-input)' },
  '.cm-scroller': { lineHeight: '1.55' },
  '.cm-content': { padding: '6px 0' },
  '.cm-line': { padding: '0 6px' },
  '.cm-gutters': { backgroundColor: 'var(--color-input)' }
})

/** A prompt in Settings: prose on the input colour, scrolling past 18rem rather than growing. */
export const promptEditorTheme = EditorView.theme({
  '&.cm-editor': { maxHeight: '18rem' },
  '&': { fontSize: 'var(--text-2xs)', backgroundColor: 'var(--color-input)' },
  '.cm-gutters': { backgroundColor: 'var(--color-input)' },
  '.cm-placeholder': { color: 'var(--color-muted)' }
})
