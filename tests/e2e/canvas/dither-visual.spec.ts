import type { Page } from '@playwright/test'

import type { Vector } from '@open-pencil/scene-graph/primitives'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import type * as DitherScenes from '#tests/helpers/canvas/dither/scene'
import { pageScene, showView, waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import { readScenePixels } from '#tests/helpers/canvas/pixels'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

async function redLevels(page: Page, lines: Vector[][]): Promise<number[]> {
  const pixels = await readScenePixels(page, lines.flat())
  let read = 0
  return lines.map((line) => {
    const reds = pixels.slice(read, read + line.length).map(([red]) => red)
    read += line.length
    return new Set(reds).size
  })
}

test('faint glows and gradients break into grain on the canvas, the bare ground stays flat', async () => {
  await showView(editor.page, { zoom: 1, panX: 0, panY: 0 })
  const probes = await pageScene<typeof DitherScenes>(
    () => editor.page,
    '/tests/helpers/canvas/dither/scene.ts'
  ).build('createFaintGlowScene')
  await waitForSettledScene(editor.page)

  const glowRows = await redLevels(editor.page, probes.glowRows)
  const fadeColumns = await redLevels(editor.page, probes.fadeColumns)
  const [ground] = await redLevels(editor.page, [probes.ground])

  expect(glowRows.filter((levels) => levels > 1).length).toBeGreaterThanOrEqual(4)
  expect(fadeColumns.filter((levels) => levels > 1).length).toBeGreaterThan(fadeColumns.length / 2)
  expect(ground).toBe(1)
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(500, 400)).toMatchSnapshot(
    'faint-glow-grain.png',
    {
      maxDiffPixelRatio: 0,
      threshold: 0
    }
  )
})
