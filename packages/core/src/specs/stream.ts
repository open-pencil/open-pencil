import { autoCloseMarkdown } from 'comark/auto-close'

/** Whether a line opens or closes a component block, such as `::instance{component="Button"}`. */
function isComponentFence(line: string): boolean {
  return line.trimStart().startsWith('::')
}

/**
 * The Markdown a spec shows while `markdown` is still being written, such as a model's streamed
 * tool input. Comark closes what is still open, as a streaming chat reply does, drops an opener
 * typed with nothing after it yet, and shows a link as its words until its URL is written. A
 * component's fence line waits for its line break, because the component draws from attributes
 * that are not all written yet.
 */
export function streamingSpecMarkdown(markdown: string): string {
  const lineStart = markdown.lastIndexOf('\n') + 1
  const written = isComponentFence(markdown.slice(lineStart))
    ? markdown.slice(0, lineStart)
    : markdown
  return autoCloseMarkdown(written, { dropTrailingOpeners: true, linkMode: 'text-only' })
}
