import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import type * as EdgeScenes from '#tests/helpers/canvas/coincident-edges/scene'
import { pageScene } from '#tests/helpers/canvas/page-scene'
import { exportedPNG } from '#tests/helpers/canvas/raster-images'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scene = pageScene<typeof EdgeScenes>(
  () => editor.page,
  '/tests/helpers/canvas/coincident-edges/scene.ts'
)

for (const edge of ['bottom', 'right', 'inset'] as const) {
  test(`fractional ${edge} clip preserves edge coverage in a 2x PNG`, async () => {
    const ids = await scene.build('clippedLayers', edge)
    expect(await exportedPNG(editor.page, ids, 2)).toMatchSnapshot(`clip-${edge}.png`, {
      maxDiffPixelRatio: 0,
      threshold: 0
    })
  })
}
