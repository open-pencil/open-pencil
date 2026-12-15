import {
  createComponentHost,
  type ComponentHost,
  type ComponentHostOptions
} from '@open-pencil/code-components'

import { hostDocument } from '@/app/code/components/host/document'
import frameScript from '@/app/code/components/host/frame/index.ts?script-file'

/**
 * Starts the editor's own component host: a sandboxed frame with an opaque origin and no network,
 * which compiles the component files it is sent. A component here imports nothing but its
 * framework; one with dependencies runs in its project's host.
 */
export function createBuiltInHost(
  options: Omit<ComponentHostOptions, 'frame'> = {}
): ComponentHost {
  return createComponentHost({
    ...options,
    frame: { srcdoc: hostDocument(frameScript, document.baseURI) }
  })
}
