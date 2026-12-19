/**
 * The built-in component host frame's script (`document.ts`): compiles the component files the
 * editor sends and mounts them with their framework. The frame has an opaque origin and no
 * network, so a component here has no dependencies but its framework.
 */
import { serveComponentHost } from '@open-pencil/code-components/frame'
import { reactAdapter } from '@open-pencil/code-components/frame/react'
import { vueAdapter } from '@open-pencil/code-components/frame/vue'

import { HOST_ROOT_ID } from '@/app/code/components/host/document'

import { compileComponent, evaluateComponent } from './compile'

let compiled = 0

serveComponentHost({
  root: document.getElementById(HOST_ROOT_ID) ?? document.body,
  adapters: { vue: vueAdapter, react: reactAdapter },
  // Only the editor that made this sandboxed frame holds it.
  accepts: () => true,
  load(request, adapter) {
    if (request.source === undefined) throw new Error('This host compiles the source it is sent.')
    // Unique to the mount: a Vue file's scoped styles are keyed by it.
    const { code, css, slots } = compileComponent(
      request.framework,
      request.source,
      request.filename,
      `c${++compiled}`
    )
    return { component: evaluateComponent(code, adapter.modules), css, slots }
  }
})
