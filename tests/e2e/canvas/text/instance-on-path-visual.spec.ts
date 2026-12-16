import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { pathInstanceDriver } from '#tests/helpers/canvas/path-instance/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const pathInstance = pathInstanceDriver(() => editor.page)

test('draws an instance’s text on its path after its component’s words change', async () => {
  const text = 'Text along a curve'
  expect(await pathInstance.retype(text)).toEqual({ text, weight: 4, onPath: true })
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(260, 260)).toMatchSnapshot(
    'text-path-instance.png'
  )
})
