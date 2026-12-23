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

function distance(a: Vector, b: Vector) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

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

function changed(a: readonly number[], b: readonly number[]) {
  return a.some((channel, index) => Math.abs(channel - (b[index] ?? 0)) > 25)
}

function unit(from: Vector, to: Vector) {
  const x = to.x - from.x
  const y = to.y - from.y
  const length = Math.hypot(x, y)
  return { x: x / length, y: y / length }
}

function cornerHandleProbes(layout: NonNullable<Awaited<ReturnType<typeof crop.layout>>>) {
  const corners = layout.image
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

function sideHandleProbe(
  layout: NonNullable<Awaited<ReturnType<typeof crop.layout>>>,
  handle: 'north' | 'east' | 'south' | 'west'
) {
  const handlePoint = layout.handles.find((candidate) => candidate.handle === handle)?.point
  if (!handlePoint) throw new Error(`Missing ${handle} crop handle`)
  const [from, to] = {
    north: [layout.image[0], layout.image[1]],
    east: [layout.image[1], layout.image[2]],
    south: [layout.image[3], layout.image[2]],
    west: [layout.image[0], layout.image[3]]
  }[handle]
  const along = unit(from, to)
  const across = { x: -along.y, y: along.x }
  return {
    x: handlePoint.x + along.x * 5 + across.x * 1.5,
    y: handlePoint.y + along.y * 5 + across.y * 1.5
  }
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
    const bounds = await editor.canvas.canvas.boundingBox()
    if (!bounds) throw new Error('Canvas has no bounding box')
    const visible = (point: Vector, radius = 2) =>
      point.x >= radius &&
      point.y >= radius &&
      point.x < bounds.width - radius &&
      point.y < bounds.height - radius

    const handlePoints = [...layout.handles.map(({ point }) => point), layout.rotation].filter(
      (point) => visible(point)
    )
    expect(handlePoints.length).toBeGreaterThanOrEqual(7)
    const selectionAnchors = [...layout.viewport, ...edgeMidpoints(layout.viewport)]
    const sourceOnlyHandles = layout.handles.filter(
      ({ point }) =>
        visible(point) && selectionAnchors.every((anchor) => distance(point, anchor) > 10)
    )
    expect(sourceOnlyHandles.length).toBeGreaterThanOrEqual(4)

    const sourcePatches = sourceOnlyHandles.map(({ point }) => patch(point))
    const viewportPatches = edgeMidpoints(layout.viewport).map((point) =>
      patch(point, [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2])
    )
    const sourcePatchPoints = sourcePatches.flat()
    const viewportPatchPoints = viewportPatches.flat()
    const probePoints = [...handlePoints, ...sourcePatchPoints, ...viewportPatchPoints]
    const cropPixels = await readOverlayPixels(editor.page, probePoints)
    expect(cropPixels.slice(0, handlePoints.length).every(overlayWhite)).toBe(true)

    const cornerProbes = cornerHandleProbes(layout).filter(({ arms, outside }) =>
      [...arms, outside].every((point) => visible(point, 3))
    )
    const sideProbe = sideHandleProbe(layout, 'east')
    const stylePatches = [...cornerProbes.flatMap(({ arms }) => arms), sideProbe].map((point) =>
      patch(point, [-1, 0, 1])
    )
    const stylePoints = stylePatches.flat()
    const stylePixels = await readOverlayPixels(editor.page, stylePoints)
    expect(
      stylePatches.map((_, index) =>
        stylePixels.slice(index * 9, (index + 1) * 9).some(overlayWhite)
      )
    ).toEqual(Array.from({ length: stylePatches.length }, () => true))
    const outsidePixels = await readOverlayPixels(
      editor.page,
      cornerProbes.map(({ outside }) => outside)
    )
    expect(outsidePixels.every((pixel) => !overlayWhite(pixel))).toBe(true)

    const sourceCrop = cropPixels.slice(
      handlePoints.length,
      handlePoints.length + sourcePatchPoints.length
    )
    const viewportCrop = cropPixels.slice(handlePoints.length + sourcePatchPoints.length)
    expect(
      viewportPatches.every((_, index) =>
        viewportCrop.slice(index * 81, (index + 1) * 81).some(overlayWhite)
      )
    ).toBe(true)

    await editor.page.keyboard.press('Enter')
    await expect.poll(() => crop.edit()).toBeNull()
    await editor.canvas.waitForRender()
    const normalPixels = await readOverlayPixels(editor.page, probePoints)
    const sourceNormal = normalPixels.slice(
      handlePoints.length,
      handlePoints.length + sourcePatchPoints.length
    )
    const viewportNormal = normalPixels.slice(handlePoints.length + sourcePatchPoints.length)

    expect(sourceCrop.filter(overlayWhite).length).toBeGreaterThan(
      sourceNormal.filter(overlayWhite).length + sourceOnlyHandles.length * 4
    )
    expect(viewportNormal.filter(selectionBlue).length).toBeGreaterThan(
      viewportCrop.filter(selectionBlue).length
    )
    expect(
      viewportCrop.filter((pixel, index) => changed(pixel, viewportNormal[index])).length
    ).toBeGreaterThan(3)
    editor.canvas.assertNoErrors()
  })
}
