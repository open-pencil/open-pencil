import { escapeAttribute } from 'entities'

import { HOST_ROOT_ID } from '@open-pencil/code-components'

export { HOST_ROOT_ID }

/** The frame's script: its own file in a build, its text in development (`?script-file`). */
export type HostFrameScript = { src: string } | { text: string }

/**
 * The host frame's policy: it runs its own script and the components compiled in it, takes their
 * styles, pictures and fonts, and reaches no server. The editor's policy applies to it as well,
 * since a `srcdoc` frame inherits its parent's.
 */
function contentSecurityPolicy(scriptSource: string): string {
  return [
    "default-src 'none'",
    `script-src ${scriptSource} 'unsafe-eval'`,
    "style-src 'unsafe-inline'",
    'img-src data: blob: https:',
    'font-src data: https:',
    "connect-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; ')
}

/**
 * The host frame's document: the bundled frame script (`frame/index.ts?script-file`) and the
 * element components mount in. `base` resolves a script file's address, as the frame has an
 * opaque origin and its policy must name the file in full.
 */
export function hostDocument(script: HostFrameScript, base: string): string {
  const page = (source: string, tag: string) =>
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${escapeAttribute(contentSecurityPolicy(source))}"></head><body style="margin:0"><div id="${HOST_ROOT_ID}"></div>${tag}</body></html>`
  if ('src' in script) {
    const src = new URL(script.src, base).href
    return page(src, `<script src="${escapeAttribute(src)}"></script>`)
  }
  // HTML ends a script at `</script` in any case; in JavaScript it appears only inside strings,
  // templates, regular expressions and comments, where `<\/` reads the same.
  const text = script.text.replace(/<\/(script)/gi, '<\\/$1')
  return page("'unsafe-inline'", `<script>${text}</script>`)
}
