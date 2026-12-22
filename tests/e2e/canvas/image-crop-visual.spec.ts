import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { imageCropDriver } from '#tests/helpers/canvas/image-crop/driver'
import type { ImageCropScenePreset } from '#tests/helpers/canvas/image-crop/scene'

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

for (const [name, preset] of cases) {
  test(`${name} crop overlay`, async () => {
    const scene = await crop.show(preset, { zoom: 1, panX: 0, panY: 0 })
    await crop.enterByDoubleClick(scene)
    await expect.poll(() => crop.edit()).toMatchObject({ nodeId: scene.nodeId })
    editor.canvas.assertNoErrors()
    expect(await editor.canvas.screenshotCanvasRegion(860, 560)).toMatchSnapshot(
      `${name}-crop-overlay.png`
    )
  })
}
