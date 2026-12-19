import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { instanceSizingDriver } from '#tests/helpers/canvas/instance-sizing-driver'
import { canvasAtOrigin } from '#tests/helpers/canvas/page-scene'

test.use({ viewport: { width: 900, height: 700 } })

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const sizing = instanceSizingDriver(() => editor.page)

test('Fill instances wrap inside narrower parents after component synchronization', async () => {
  await editor.page.mouse.move(840, 620)
  await sizing.showOverrides()
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('instance-fill-sizing.png')
})

test('inherited text wraps at each placed width after a component edit', async () => {
  await editor.page.mouse.move(840, 620)
  const widths = await sizing.editInheritedMessage(
    'Move the meeting to Thursday morning. Leave enough time to review the last two pages together.'
  )
  expect(widths).toEqual([
    { width: 248, inherited: true },
    { width: 188, inherited: true }
  ])
  const shot = await canvasAtOrigin(editor.canvas, false, { width: 596, height: 203 })
  editor.canvas.assertNoErrors()
  expect(shot).toMatchSnapshot('inherited-fill-sizing.png')
})
