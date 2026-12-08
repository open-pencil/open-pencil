import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

const SAVED_ONLY_FONT = 'Acme Condensed'

test('a missing face its saved glyphs still draw reads as saved until the text is edited', async ({
  page
}) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()

  const nodeId = await page.evaluate((family) => {
    const store = window.openPencil?.getStore?.()
    if (!store) {
      throw new Error('OpenPencil store not initialized')
    }
    const square = new Uint8Array(37)
    const view = new DataView(square.buffer)
    for (const [index, [command, x, y]] of [
      [1, 0.05, 0],
      [2, 0.55, 0],
      [2, 0.55, 0.7],
      [2, 0.05, 0.7]
    ].entries()) {
      square[index * 9] = command
      view.setFloat32(index * 9 + 1, x, true)
      view.setFloat32(index * 9 + 5, y, true)
    }
    const text = 'Saved'
    const node = store.graph.createNode('TEXT', store.state.currentPageId, {
      x: 120,
      y: 120,
      width: 240,
      height: 40,
      text,
      fontFamily: family,
      fontSize: 32,
      derivedTextGlyphs: [...text].map((_, index) => ({
        commandsBlob: square.slice(),
        x: index * 20,
        y: 32,
        fontSize: 32,
        firstCharacter: index
      }))
    })
    store.requestRender()
    return node.id
  }, SAVED_ONLY_FONT)

  const banner = page.getByTestId('font-status-banner')
  const issue = page.getByTestId('font-status-issue')
  await expect(banner).toContainText('1 missing font face still draws as saved')
  await page.getByTestId('font-status-toggle').click()
  await expect(issue).toContainText(`${SAVED_ONLY_FONT} Regular`)
  await expect(issue).toContainText('looks as saved; edits switch to Inter')

  await page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) {
      throw new Error('OpenPencil store not initialized')
    }
    store.updateNode(id, { text: 'Saved!' })
  }, nodeId)

  await expect(banner).toContainText('1 font face is unavailable or substituted')
  await expect(issue).toContainText(`${SAVED_ONLY_FONT} Regular → Inter`)
})
