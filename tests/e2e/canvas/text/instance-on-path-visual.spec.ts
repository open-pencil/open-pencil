import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { expectCanvas } from '#tests/helpers/canvas/page-scene'
import { pathInstanceDriver } from '#tests/helpers/canvas/path-instance/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const pathInstance = pathInstanceDriver(() => editor.page)

test('draws an instance’s text on its path after its component’s words change', async () => {
  const text = 'Text along a curve'
  expect(await pathInstance.retype(text)).toEqual({ text, weight: 4, onPath: true })
  await expectCanvas(editor.canvas, 'text-path-instance', { region: { width: 260, height: 260 } })
})
