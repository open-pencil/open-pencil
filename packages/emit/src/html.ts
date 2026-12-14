/**
 * Text for a `<script>` or `<style>` element, which ends at the first closing tag for its kind of
 * element, and whose script also changes how it is read after `<!--`. Strings in a script and
 * values in a stylesheet can come from an imported design, so such a tag in them is written with
 * a backslash, as `<\/style` and `<\!--`, which JavaScript strings and CSS both read back as
 * they were.
 */
export function rawText(content: string): string {
  return content.replace(/<(?=\/(?:script|style)|!--)/gi, '<\\')
}

/** A `<script>` or `<style>` element holding `content`, which `rawText` keeps inside it. */
export function rawTextElement(tag: 'script' | 'style', content: string): string {
  return `<${tag}>${rawText(content)}</${tag}>`
}
