import { escapeAttribute } from 'entities'

/** A sandboxed frame's script: its own file in a build, its text in development (`?script-file`). */
export type SandboxFrameScript = { src: string } | { text: string }

/**
 * What a sandboxed frame may load besides its script: nothing. A frame that needs more says so
 * (`SandboxDocumentOptions.policy`). The editor's policy applies to the frame as well, since a
 * `srcdoc` frame inherits its parent's: a build loads the script from the app's files, which both
 * allow, and development, where the editor has no policy, inlines it.
 */
const SANDBOX_POLICY = {
  'default-src': "'none'",
  'connect-src': "'none'",
  'img-src': "'none'",
  'media-src': "'none'",
  'font-src': "'none'",
  'style-src': "'none'",
  'object-src': "'none'",
  'frame-src': "'none'",
  'worker-src': "'none'",
  'base-uri': "'none'",
  'form-action': "'none'"
}

export interface SandboxDocumentOptions {
  /** The kinds of source this frame may load after all, each with where from. */
  policy?: Partial<Pick<typeof SANDBOX_POLICY, 'img-src' | 'font-src' | 'style-src' | 'worker-src'>>
  /** The markup of the page's body, before the script. */
  body?: string
}

/**
 * The document of a sandboxed frame of the app: its bundled script (`?script-file`) under a
 * strict CSP. `base` resolves a script file's address, as the frame has an opaque origin and its
 * policy must name the file in full.
 */
export function sandboxDocument(
  script: SandboxFrameScript,
  base: string,
  { policy, body = '' }: SandboxDocumentOptions = {}
): string {
  const page = (source: string, tag: string) => {
    const directives = {
      ...SANDBOX_POLICY,
      ...policy,
      'script-src': `${source} 'unsafe-eval'`
    }
    const content = Object.entries(directives)
      .map(([name, sources]) => `${name} ${sources}`)
      .join('; ')
    return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${escapeAttribute(content)}"></head><body style="margin:0">${body}${tag}</body></html>`
  }
  if ('src' in script) {
    const src = new URL(script.src, base).href
    return page(src, `<script src="${escapeAttribute(src)}"></script>`)
  }
  // HTML ends a script at `</script` in any case; in JavaScript it appears only inside strings,
  // templates, regular expressions and comments, where `<\/` reads the same.
  const text = script.text.replace(/<\/(script)/gi, '<\\/$1')
  return page("'unsafe-inline'", `<script>${text}</script>`)
}
