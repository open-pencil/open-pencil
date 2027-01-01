import type { Page } from '@playwright/test'

import { RULER_SIZE } from '@open-pencil/core/constants'
import { expectDefined } from '@open-pencil/test-support/assert'

import type * as GuideScenes from './copied-guides/scene'
import { pageScene } from './page-scene'

export class CanvasGuideDriver {
  readonly scenes = pageScene<typeof GuideScenes>(
    () => this.page,
    '/tests/helpers/canvas/copied-guides/scene.ts'
  )

  constructor(private readonly page: Page) {}

  frame() {
    return this.scenes.build('frame')
  }

  activePage() {
    return this.page.evaluate(() => window.openPencil?.getStore?.().state.currentPageId)
  }

  readOnlyAndBlur() {
    return this.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      const field = document.activeElement
      if (!store || !(field instanceof HTMLInputElement)) throw new Error('Expected edit')
      store.setReadOnly(true)
      field.blur()
    })
  }

  positions(ownerId: string) {
    return this.page.evaluate(
      (id) =>
        window.openPencil
          ?.getStore?.()
          .graph.getNode(id)
          ?.guides.map((g) => g.position),
      ownerId
    )
  }

  /** A document change between the start and end of typing. */
  moveWhileTyping(position: number) {
    return this.page.evaluate((position) => {
      const store = window.openPencil?.getStore?.()
      const target = store?.state.guides.selected
      if (!store || !target) throw new Error('No selected guide')
      store.moveGuide(target.ownerId, target.guideId, position)
    }, position)
  }

  /** The field loses focus in the same turn that another guide becomes selected. */
  switchWhileTyping() {
    return this.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      const ownerId = store?.state.currentPageId
      const guides = ownerId && store.graph.getNode(ownerId)?.guides
      if (!store || !ownerId || !guides || guides.length !== 2) throw new Error('Need two guides')
      const field = document.activeElement
      if (!(field instanceof HTMLInputElement)) throw new Error('Expected number input')
      store.setSelectedGuide({ ownerId, guideId: guides[0].id })
      field.blur()
    })
  }

  async addFromRuler(axis: 'x' | 'y', x: number, y: number) {
    if (x <= RULER_SIZE || y <= RULER_SIZE) {
      throw new Error('Canvas guide destination must be outside the rulers')
    }

    const canvas = expectDefined(
      await this.page.getByTestId('canvas-element').boundingBox(),
      'canvas bounds'
    )
    const startX = axis === 'x' ? RULER_SIZE / 2 : x
    const startY = axis === 'x' ? y : RULER_SIZE / 2
    await this.page.mouse.move(canvas.x + startX, canvas.y + startY)
    await this.page.mouse.down()
    await this.page.mouse.move(canvas.x + x, canvas.y + y, { steps: 10 })
    await this.page.mouse.up()

    return { x: canvas.x + x, y: canvas.y + y }
  }

  /** The selected guide, and the open page's guides. */
  state() {
    return this.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      return {
        selected: store.state.guides.selected,
        guides: store.graph.getNode(store.state.currentPageId)?.guides
      }
    })
  }
}
