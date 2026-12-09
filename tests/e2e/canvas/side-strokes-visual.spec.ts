import type { Vector } from '@open-pencil/scene-graph/primitives'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { readScenePixels } from '#tests/helpers/canvas/pixels'
import { strokeSceneDriver } from '#tests/helpers/canvas/strokes/driver'
import { ONE_SIDED_FRAMES } from '#tests/helpers/canvas/strokes/scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scene = strokeSceneDriver(() => editor.page, 'createSideStrokesScene')
const oneSided = strokeSceneDriver(() => editor.page, 'createOneSidedStrokesScene')

// The ring, corner radii, and dashes are checked against Figma in packages/core/tests/canvas/strokes/sides.test.ts.
test('strokes with sides of their own weights', async () => {
  await scene.show()
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  // The corners are small next to the canvas: pin an absolute pixel budget below one corner,
  // and a colour threshold under the gap between a translucent stroke and the canvas.
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('side-strokes.png', {
    maxDiffPixels: 24,
    threshold: 0.05
  })
})

// A zoom that puts the frames' edges between device pixels, where a side without weight showed
// a faint line on the canvas though export drew none (#2831).
const VIEW = { panX: 20, panY: 20, zoom: 0.61 }

/** Points across the middle of each side without weight, a pixel and a half either way. */
function unstrokedSidePoints(): Vector[] {
  const offsets = [-1.5, -1, -0.5, 0, 0.5, 1, 1.5]
  const screen = (x: number, y: number) => ({
    x: VIEW.panX + x * VIEW.zoom,
    y: VIEW.panY + y * VIEW.zoom
  })
  return ONE_SIDED_FRAMES.flatMap((frame) => {
    const [top, right, bottom, left] = frame.sides
    const middleX = frame.x + frame.width / 2
    const middleY = frame.y + frame.height / 2
    const lines: Vector[] = [
      ...(top === 0 ? [screen(middleX, frame.y)] : []),
      ...(bottom === 0 ? [screen(middleX, frame.y + frame.height)] : [])
    ].flatMap((at) => offsets.map((offset) => ({ x: at.x, y: at.y + offset })))
    const columns: Vector[] = [
      ...(left === 0 ? [screen(frame.x, middleY)] : []),
      ...(right === 0 ? [screen(frame.x + frame.width, middleY)] : [])
    ].flatMap((at) => offsets.map((offset) => ({ x: at.x + offset, y: at.y })))
    return [...lines, ...columns]
  })
}

test.describe('at one device pixel per CSS pixel', () => {
  test.use({ deviceScaleFactor: 1 })

  test('a stroke on one side draws nothing on the others between device pixels', async () => {
    await oneSided.show()
    await editor.canvas.setView(VIEW)
    editor.canvas.assertNoErrors()
    const points = unstrokedSidePoints()
    const pixels = await readScenePixels(editor.page, points)
    const lit = pixels.flatMap((pixel, index) =>
      Math.max(pixel[0], pixel[1], pixel[2]) > 0 ? [{ at: points[index], pixel }] : []
    )
    expect(lit).toEqual([])
    expect(await editor.canvas.screenshotCanvasRegion(780, 280)).toMatchSnapshot(
      'one-sided-strokes.png',
      { threshold: 0.1 }
    )
  })
})
