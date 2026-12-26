import type { Vector } from '@open-pencil/scene-graph/primitives'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { imageCropDriver } from '#tests/helpers/canvas/image-crop/driver'
import type { ImageCropScenePreset } from '#tests/helpers/canvas/image-crop/scene'
import { readOverlayPixels } from '#tests/helpers/canvas/pixels'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const crop = imageCropDriver(
  () => editor.page,
  () => editor.canvas
)

const cases: Array<[string, ImageCropScenePreset]> = [
  ['rectangle', 'rectangle'],
  ['ellipse-clipped', 'ellipse'],
  ['image-stroke', 'stroke'],
  ['sheared-affine', 'sheared']
]

function patch(center: Vector, offsets: readonly number[] = [-2, -1, 0, 1, 2]) {
  return offsets.flatMap((y) => offsets.map((x) => ({ x: center.x + x, y: center.y + y })))
}

function edgeMidpoints(points: readonly Vector[]) {
  return points.map((point, index) => {
    const next = points[(index + 1) % points.length]
    return { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 }
  })
}

function overlayWhite(pixel: readonly number[]) {
  return pixel[3] >= 250 && pixel[0] >= 250 && pixel[1] >= 250 && pixel[2] >= 250
}

function selectionBlue(pixel: readonly number[]) {
  return pixel[3] >= 240 && pixel[2] >= 180 && pixel[2] - pixel[0] > 80 && pixel[2] - pixel[1] > 30
}

function unit(from: Vector, to: Vector) {
  const x = to.x - from.x
  const y = to.y - from.y
  const length = Math.hypot(x, y)
  return { x: x / length, y: y / length }
}

function cornerHandleProbes(layout: NonNullable<Awaited<ReturnType<typeof crop.layout>>>) {
  const corners = layout.viewport
  return [
    [0, 1, 3],
    [1, 0, 2],
    [2, 3, 1],
    [3, 2, 0]
  ].map(([corner, next, previous]) => {
    const point = corners[corner]
    const first = unit(point, corners[next])
    const toward = unit(point, corners[previous])
    let second = { x: -first.y, y: first.x }
    if (second.x * toward.x + second.y * toward.y < 0) second = { x: -second.x, y: -second.y }
    return {
      arms: [
        { x: point.x + first.x * 5, y: point.y + first.y * 5 },
        { x: point.x + second.x * 5, y: point.y + second.y * 5 }
      ],
      outside: {
        x: point.x - (first.x + second.x) * 2,
        y: point.y - (first.y + second.y) * 2
      }
    }
  })
}

for (const [name, preset] of cases) {
  test(`${name} crop overlay`, async ({ page: _page }, testInfo) => {
    testInfo.snapshotSuffix = ''
    const scene = await crop.show(preset, { zoom: 1, panX: 0, panY: 0 })
    await crop.enterByDoubleClick(scene)
    await expect.poll(() => crop.edit()).toMatchObject({ nodeId: scene.nodeId })
    await editor.canvas.waitForRender()
    editor.canvas.assertNoErrors()
    const snapshot = await editor.canvas.screenshotCanvasRegion()
    expect(snapshot).toMatchSnapshot(`image-crop-${name}.png`, {
      maxDiffPixelRatio: 0.01
    })
    const layout = await crop.layout()
    if (!layout) throw new Error('Missing crop overlay layout')

    // The layer carries the handles: a bar on each side, and a bracket bending in at each corner.
    const bars = edgeMidpoints(layout.viewport).map((point) => patch(point))
    const corners = cornerHandleProbes(layout)
    const arms = corners.flatMap((probe) => probe.arms.map((point) => patch(point, [-1, 0, 1])))
    const outside = corners.map((probe) => [probe.outside])
    const handles = [...bars, ...arms]
    const probes = [...handles, ...outside]
    const read = async () => {
      const pixels = await readOverlayPixels(editor.page, probes.flat())
      let offset = 0
      return probes.map((points) => pixels.slice(offset, (offset += points.length)))
    }
    const shown = await read()
    expect(shown.slice(0, handles.length).every((pixels) => pixels.some(overlayWhite))).toBe(true)
    expect(shown.slice(handles.length).every((pixels) => !pixels.some(overlayWhite))).toBe(true)

    await editor.page.keyboard.press('Enter')
    await expect.poll(() => crop.edit()).toBeNull()
    await editor.canvas.waitForRender()
    const selected = (await read()).slice(0, bars.length)
    expect(selected.flat().some(selectionBlue)).toBe(true)
    editor.canvas.assertNoErrors()
  })
}
