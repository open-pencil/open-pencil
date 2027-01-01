import type { Page } from '@playwright/test'

import type * as SizingFixture from './instance-sizing'
import { loadSceneFonts, pageScene } from './page-scene'

export function instanceSizingDriver(page: () => Page) {
  const scene = pageScene<typeof SizingFixture>(page, '/tests/helpers/canvas/instance-sizing.ts')

  async function build(inherited: boolean) {
    const { boardId, componentId } = await scene.build('createInstanceSizingScene', inherited)
    await loadSceneFonts(page(), [boardId, componentId])
    return componentId
  }

  return {
    async showOverrides() {
      await build(false)
      await page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Editor unavailable')
        store.zoomToFit()
        store.requestRender()
      })
    },
    async editInheritedMessage(text: string) {
      const componentId = await build(true)
      return page().evaluate(
        ({ componentId, text }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('Editor unavailable')
          const { graph } = store
          const [source] = graph.getChildren(componentId)
          store.updateNode(source.id, { text })
          graph.syncInstances(componentId)
          store.requestRender()
          return graph.getInstances(componentId).map((copy) => {
            const [message] = graph.getChildren(copy.id)
            return { width: message.width, inherited: message.text === text }
          })
        },
        { componentId, text }
      )
    }
  }
}
