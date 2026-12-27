/**
 * Stylesheet text for a `<style>` element, which ends at the first `</style`. Values in a
 * stylesheet can come from an imported design, and no CSS escape writes `<`, so that tag is
 * written `<\/style`, which CSS reads back as `</style`.
 */
export function styleText(css: string): string {
  return css.replace(/<\/(?=style)/gi, '<\\/')
}

/** A `<style>` element holding `css`, which stays inside it. */
export function styleElement(css: string): string {
  return `<style>${styleText(css)}</style>`
}
