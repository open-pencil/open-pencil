import type { SceneNode } from '@open-pencil/scene-graph'
import { getAxisAlignedWorldBounds } from '@open-pencil/scene-graph/coordinate'

import type { EditorContext } from '#core/editor/types'
import { fitViewport, SELECTION_INSETS, withChrome } from '#core/editor/viewport/actions'

export function createComponentFocusActions(ctx: EditorContext) {
  /**
   * Selects the component on its page and shows it as Figma's Go to main component does: fitted
   * with 50 px a side, as zoom to selection fits, but never zoomed in past 100%, or past the zoom
   * the view had where that is closer.
   */
  async function focusComponent(
    componentId: string,
    switchPage: (pageId: string) => Promise<void>
  ) {
    const component = ctx.graph.getNode(componentId)
    if (component?.type !== 'COMPONENT' && component?.type !== 'COMPONENT_SET') return

    let page: SceneNode | undefined = component
    while (page && page.type !== 'CANVAS') {
      page = page.parentId ? ctx.graph.getNode(page.parentId) : undefined
    }
    if (page && page.id !== ctx.state.currentPageId) await switchPage(page.id)

    ctx.setSelectedIds(new Set([component.id]))

    const view = fitViewport(
      getAxisAlignedWorldBounds(component, ctx.graph),
      ctx.getViewportSize(),
      withChrome(SELECTION_INSETS, ctx.getViewportChrome()),
      Math.max(ctx.state.zoom, 1)
    )
    ctx.state.zoom = view.zoom
    ctx.state.panX = view.panX
    ctx.state.panY = view.panY
    ctx.requestRender()
  }

  async function goToMainComponent(
    selectedNode: SceneNode | undefined,
    switchPage: (pageId: string) => Promise<void>
  ) {
    if (!selectedNode?.componentId) return
    const main = ctx.graph.getMainComponent(selectedNode.id)
    if (!main) return
    // A library's copy sits on a hidden page and can't be edited here: its own file edits it.
    if (main.librarySource?.readOnly) {
      ctx.emitEditorEvent('component:library-main-requested', main.id)
      return
    }
    await focusComponent(main.id, switchPage)
  }

  return { focusComponent, goToMainComponent }
}
