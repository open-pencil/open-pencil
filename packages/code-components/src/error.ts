import type { CodeComponentProp } from '@open-pencil/scene-graph/code-components'

/** A component its host failed to mount, with the props it declares, which it may have needed. */
export class ComponentRenderError extends Error {
  constructor(
    message: string,
    readonly props: CodeComponentProp[]
  ) {
    super(message)
    this.name = 'ComponentRenderError'
  }
}
