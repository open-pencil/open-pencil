import type { ComponentHost } from '@open-pencil/code-components'
import {
  installCodeComponentRenderer,
  renderCodeComponent,
  type CodeComponentRender
} from '@open-pencil/core/code-components'
import {
  codeSlotPlaceholderBoxes,
  type CodeComponent,
  type CodeSlotBox
} from '@open-pencil/scene-graph/code-components'

import { componentLayers } from '@/app/code/components/host/layers'
import { projectChanged } from '@/app/code/components/project/follow'

/** The name of the host that renders `component`: a project's, by the settings' dev server. */
export async function hostNameOf(component: CodeComponent): Promise<string> {
  const { componentHostName } = await import('@/app/code/components/host')
  return componentHostName(component)
}

/**
 * Runs `work` with the host that renders `component`, started with the first component it
 * renders and kept started until `work` settles.
 */
async function withComponentHost<T>(
  component: CodeComponent,
  work: (host: ComponentHost) => Promise<T>
): Promise<T> {
  const { withStartedHost } = await import('@/app/code/components/host/pool')
  return withStartedHost(await hostNameOf(component), projectChanged, work)
}

/** The layers of what `component` renders with its props, in the session's host. */
async function hostRender(
  component: CodeComponent,
  slots: readonly CodeSlotBox[]
): Promise<CodeComponentRender> {
  return withComponentHost(component, async (rendering) => {
    const mount = await rendering.mount(component, codeSlotPlaceholderBoxes(slots))
    try {
      const { snapshot } = mount.rendered
      if (!snapshot) throw new Error('The component host reported no render.')
      const layers = await componentLayers(snapshot, component.filename)
      return { layers, props: mount.rendered.props, slots: mount.rendered.slots }
    } finally {
      await mount.unmount()
    }
  })
}

/**
 * Makes the app's component host what draws code components, for the editor and for anything
 * that renders them through Core, such as design JSX an agent writes. The host itself starts
 * with the first component rendered.
 */
export function installComponentHost(): void {
  installCodeComponentRenderer(hostRender)
}

/** The layers of what `component` renders with its props. */
export async function renderedLayers(
  component: CodeComponent,
  slots: readonly CodeSlotBox[] = []
): Promise<CodeComponentRender> {
  const layers = await renderCodeComponent(component, slots)
  if (!layers) throw new Error('Nothing here renders components')
  return layers
}
