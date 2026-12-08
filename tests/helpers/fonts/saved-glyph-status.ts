import type { Page } from '@playwright/test'

import type { Vector } from '@open-pencil/scene-graph/primitives'

import { expect } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { loadSceneFonts, pageScene, showView } from '#tests/helpers/canvas/page-scene'
import {
  SAVED_GLYPH_LAYER_BOX,
  SAVED_GLYPH_LAYER_COPIES,
  SAVED_GLYPH_LAYER_FONT_SIZE
} from '#tests/helpers/canvas/saved-glyph-layer/scene'
import type * as SavedGlyphLayerScenes from '#tests/helpers/canvas/saved-glyph-layer/scene'

export function savedGlyphStatusDriver(page: () => Page) {
  const scenes = pageScene<typeof SavedGlyphLayerScenes>(
    page,
    '/tests/helpers/canvas/saved-glyph-layer/scene.ts'
  )
  let textIds: string[] = []
  const banner = () => page().getByTestId('font-status-banner')
  const editingTextId = () =>
    page().evaluate(() => window.openPencil?.getStore?.().state.editingTextId ?? null)

  async function firstTextMiddleOnceViewSettles(): Promise<Vector> {
    const [first] = SAVED_GLYPH_LAYER_COPIES
    const canvas = new CanvasHelper(page())
    const middle = () =>
      canvas.screenPositionOf({
        x: first.x + SAVED_GLYPH_LAYER_FONT_SIZE / 2,
        y: SAVED_GLYPH_LAYER_BOX.y + SAVED_GLYPH_LAYER_BOX.height / 2
      })
    let seen = await middle()
    await expect
      .poll(async () => {
        const now = await middle()
        const still = now.x === seen.x && now.y === seen.y
        seen = now
        return still
      })
      .toBe(true)
    return seen
  }

  return {
    banner,
    issues: () => page().getByTestId('font-status-issue'),

    async show() {
      await showView(page(), { zoom: 1, panX: 0, panY: 0 })
      textIds = await scenes.build('createSavedGlyphLayerScene')
      await loadSceneFonts(page(), textIds)
      await expect(banner()).toBeVisible()
    },

    async expandIssues() {
      await page().getByTestId('font-status-toggle').click()
    },

    async startEditingFirstText() {
      const inside = await firstTextMiddleOnceViewSettles()
      await page().mouse.dblclick(inside.x, inside.y)
      await expect.poll(editingTextId).toBe(textIds[0])
    },

    async type(characters: string) {
      await page().keyboard.press('End')
      await page().keyboard.type(characters)
    },

    async stopEditing() {
      await page().keyboard.press('Escape')
      await expect.poll(editingTextId).toBeNull()
    }
  }
}
