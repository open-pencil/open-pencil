import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { meshDriver } from '#tests/helpers/canvas/mesh/driver'

// pen.dev's mesh_gradient model: Coons cells, smoothstep blending, automatic handles a quarter
// of the default spacing (#2492).

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

const mesh = meshDriver(() => editor.page)

test('a mesh gradient draws curved cells that blend smoothly', async () => {
  await mesh.show()
  await editor.page.evaluate(() => window.openPencil?.getStore?.().select([]))
  await editor.canvas.waitForRender()
  expect(await editor.canvas.screenshotCanvasRegion(600, 480)).toMatchSnapshot('mesh.png', {
    threshold: 0.1
  })
  editor.canvas.assertNoErrors()
})

test('an edited mesh shows its grid, points, and the selected point’s handles', async () => {
  const nodeId = await mesh.show()
  await mesh.edit(nodeId)
  await editor.canvas.waitForRender()
  expect(await editor.canvas.screenshotCanvasRegion(600, 480)).toMatchSnapshot('mesh-handles.png')
  editor.canvas.assertNoErrors()
})
