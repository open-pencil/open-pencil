import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import type * as SizingFixture from '#tests/helpers/canvas/instance-sizing'
import { buildInstanceResizeScene } from '#tests/helpers/canvas/instance-sizing-driver'
import { pageModule } from '#tests/helpers/runner/browser/handle'

test.use({ viewport: { width: 900, height: 700 } })

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

test('Fill instances wrap inside narrower parents after component synchronization', async () => {
  const instanceSizingModule = await pageModule<typeof SizingFixture>(
    editor.page,
    '/tests/helpers/canvas/instance-sizing.ts'
  )
  await instanceSizingModule.evaluate(async ({ createInstanceSizingScene }) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const { boardId, componentId } = await createInstanceSizingScene(
      store.graph,
      store.state.currentPageId
    )
    await store.loadFontsForNodes([boardId, componentId])
    store.clearSelection()
    store.zoomToFit()
    store.requestRender()
  })
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('instance-fill-sizing.png')
})

test('a selection of an inherited layer and a locked layer has no resize handles', async () => {
  const scene = await buildInstanceResizeScene(editor.page)
  await scene.select('inherited', 'locked')
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot(
    'mixed-locked-inherited-selection.png',
    { maxDiffPixelRatio: 0, threshold: 0 }
  )
})
