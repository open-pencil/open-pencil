import type { Page } from '@playwright/test'

import type { TitleAction, TitleButton, TitleMark } from '@open-pencil/core/canvas'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { CanvasHelper } from '#tests/helpers/canvas'
import type * as Scenes from '#tests/helpers/canvas/frame-header/scene'
import { pageScene, waitForSettledScene } from '#tests/helpers/canvas/page-scene'

/** The active pane's canvas, which the title buttons' places are measured in. */
const ACTIVE_CANVAS = '[data-active-pane="true"] [data-test-id="canvas-element"]'

/** The titles above frames: their marks and buttons on the canvas, and the frames under them. */
export function frameHeaderDriver(page: () => Page, canvas: () => CanvasHelper) {
  /** The buttons the active pane drew on a layer's title, in order, at their screen centres. */
  function titleButtons(id: string) {
    return page().evaluate(
      ({ id, selector }) => {
        const store = window.openPencil?.getStore?.()
        const box = document.querySelector(selector)?.getBoundingClientRect()
        if (!store || !box) throw new Error('The editor is not ready')
        return (store.renderer?.titleHits.buttons ?? [])
          .filter((placed) => placed.nodeId === id)
          .map(({ button, rect }) => ({
            button,
            x: box.left + rect.x + rect.width / 2,
            y: box.top + rect.y + rect.height / 2
          }))
      },
      { id, selector: ACTIVE_CANVAS }
    )
  }

  return {
    scene: pageScene<typeof Scenes>(page, '/tests/helpers/canvas/frame-header/scene.ts'),
    /** The names of the buttons a layer's title shows. */
    buttonsOn: async (id: string) => (await titleButtons(id)).map(({ button }) => button),
    /** Clicks a button on a layer's title once the canvas has drawn it. */
    async clickButton(id: string, button: TitleButton, which: 'left' | 'right' = 'left') {
      let at: Vector | undefined
      await canvas().waitForRender()
      for (let attempt = 0; attempt < 20 && !at; attempt++) {
        at = (await titleButtons(id)).find((placed) => placed.button === button)
        if (!at) await canvas().waitForRender()
      }
      if (!at) throw new Error(`No ${button} on the title`)
      await page().mouse.click(at.x, at.y, { button: which })
    },
    menu: () => page().getByTestId('title-button-menu'),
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
    /** Shows marks and buttons in the titles, none of them only on hover, and statuses on `ids`. */
    async showTitles(titleMarks: TitleMark[], titleActions: TitleAction[], ids: string[] = []) {
      await page().evaluate(
        ({ titleMarks, titleActions, ids }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          if (ids.length > 0) store.setStatus(ids, 'ready-for-dev')
          store.state.titleLayout = { marks: titleMarks, actions: titleActions, hoverActions: [] }
          store.requestRender()
        },
        { titleMarks, titleActions, ids }
      )
      await waitForSettledScene(page())
    }
  }
}
