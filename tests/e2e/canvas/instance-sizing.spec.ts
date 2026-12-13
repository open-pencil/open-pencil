import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import type * as SizingFixture from '#tests/helpers/canvas/instance-sizing'
import { canvasAtOrigin, pageScene } from '#tests/helpers/canvas/page-scene'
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

test('inherited text wraps at each placed width after a component edit', async () => {
  await editor.page.mouse.move(840, 620)
  const scene = pageScene<typeof SizingFixture>(
    () => editor.page,
    '/tests/helpers/canvas/instance-sizing.ts'
  )
  const { boardId, componentId } = await scene.build('createInstanceSizingScene', true)
  const widths = await editor.page.evaluate(
    async ({ boardId, componentId }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Editor unavailable')
      const { graph } = store
      await store.loadFontsForNodes([boardId, componentId])
      const messages = graph.getChildren(boardId).map((container) => {
        const [, copy] = graph.getChildren(container.id)
        return graph.getChildren(copy.id)[0]
      })
      const [source] = graph.getChildren(componentId)
      store.updateNode(source.id, {
        text: 'Move the meeting to Thursday morning. Leave enough time to review the last two pages together.'
      })
      graph.syncInstances(componentId)
      store.requestRender()
      return messages.map((message) => ({
        width: message.width,
        inherited: message.text === source.text
      }))
    },
    { boardId, componentId }
  )
  expect(widths).toEqual([
    { width: 248, inherited: true },
    { width: 188, inherited: true }
  ])
  const shot = await canvasAtOrigin(editor.canvas, false, { width: 596, height: 203 })
  editor.canvas.assertNoErrors()
  expect(shot).toMatchSnapshot('inherited-fill-sizing.png')
})
