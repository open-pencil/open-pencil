import type { Page } from '@playwright/test'

import type { TitleActions, TitleMark } from '@open-pencil/core/canvas'

import type { CanvasHelper } from '#tests/helpers/canvas'
import type * as Scenes from '#tests/helpers/canvas/frame-header/scene'
import { pageScene, waitForSettledScene } from '#tests/helpers/canvas/page-scene'

/** The header above a frame: its buttons, its title on the canvas, and the frames under it. */
export function frameHeaderDriver(page: () => Page, canvas: () => CanvasHelper) {
  const header = () => page().getByTestId('frame-header')
  return {
    scene: pageScene<typeof Scenes>(page, '/tests/helpers/canvas/frame-header/scene.ts'),
    header,
    action: (name: string) => header().getByRole('button', { name }),
    select: (id: string) =>
      page().evaluate((id) => window.openPencil?.getStore?.().select([id]), id),
    selection: () =>
      page().evaluate(() => [...(window.openPencil?.getStore?.().state.selectedIds ?? [])]),
    frameX: (id: string) =>
      page().evaluate((id) => window.openPencil?.getStore?.().graph.getNode(id)?.x, id),
    /** Clicks a frame's name above it, as a person selects one. */
    async clickName(id: string) {
      const corner = await page().evaluate(
        (id) => window.openPencil?.getStore?.().graph.getAbsolutePosition(id),
        id
      )
      if (!corner) throw new Error('The editor is not ready')
      const at = await canvas().screenPositionOf(corner)
      await page().mouse.click(at.x + 8, at.y - 12)
    },
    /** Shows marks in the titles, statuses on `ids`, and room for a title's buttons. */
    async showTitles(titleMarks: TitleMark[], titleActions: TitleActions, ids: string[]) {
      await page().evaluate(
        ({ titleMarks, titleActions, ids }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          store.setStatus(ids, 'ready-for-dev')
          Object.assign(store.state, { titleMarks, titleActions })
          store.requestRender()
        },
        { titleMarks, titleActions, ids }
      )
      await waitForSettledScene(page())
    }
  }
}
