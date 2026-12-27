import { HOST_ROOT_ID } from '@open-pencil/code-components'

import { sandboxDocument, type SandboxFrameScript } from '@/app/code/sandbox/document'

/**
 * The host frame's document: the bundled frame script (`frame/index.ts?script-file`) and the
 * element components mount in. The components compiled in it take their styles, pictures and
 * fonts, and reach no server.
 */
export function hostDocument(script: SandboxFrameScript, base: string): string {
  return sandboxDocument(script, base, {
    policy: {
      'style-src': "'unsafe-inline'",
      'img-src': 'data: blob: https:',
      'font-src': 'data: https:'
    },
    body: `<div id="${HOST_ROOT_ID}"></div>`
  })
}
