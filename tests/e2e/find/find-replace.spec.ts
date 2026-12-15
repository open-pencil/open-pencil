import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { showView, waitForSettledScene } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetupWithClear('/?test&no-rulers')

const panel = () => editor.page.getByRole('search')
const field = () => panel().getByRole('searchbox')
const results = () => panel().getByRole('listitem').getByRole('button')

/** Texts down a card, the first with a word across two styles and the last turned. */
async function seedTexts(texts: string[]) {
  const seeded = await editor.page.evaluate((contents) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const card = store.graph.createNode('FRAME', store.state.currentPageId, {
      x: 20,
      y: 20,
      width: 320,
      height: 40 + contents.length * 50,
      clipsContent: true,
      fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
    })
    const ids = contents.map(
      (text, index) =>
        store.graph.createNode('TEXT', card.id, {
          name: `Text ${index + 1}`,
          text,
          x: 24,
          y: 24 + index * 50,
          width: 280,
          height: 28,
          fontSize: 20,
          // Capitals that lengthen the text before the match: ß shows as SS.
          textCase: text.includes('ß') ? 'UPPER' : 'ORIGINAL',
          rotation: index > 1 && index === contents.length - 1 ? 8 : 0,
          styleRuns: index === 0 ? [{ start: 3, length: 5, style: { fontWeight: 700 } }] : []
        }).id
    )
    store.requestRender()
    return ids
  }, texts)
  return seeded
}

function textsOf(ids: string[]) {
  return editor.page.evaluate((nodeIds) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return nodeIds.map((id) => store.graph.getNode(id)?.text)
  }, ids)
}

function selectedIds() {
  return editor.page.evaluate(() => [...(window.openPencil?.getStore?.()?.state.selectedIds ?? [])])
}

async function find(query: string) {
  await editor.page.keyboard.press('ControlOrMeta+f')
  await expect(field()).toBeFocused()
  await field().fill(query)
}

test.afterEach(async () => {
  editor.canvas.assertNoErrors()
  // These tests share one document, which keeps its search.
  await editor.page.evaluate(() => {
    const search = window.openPencil?.getStore?.()?.find
    if (!search) return
    search.close()
    search.replacing.value = false
    Object.assign(search.options, { query: '', replacement: '', kind: 'all' })
  })
})

test('lists a row per match and walks them from the field or the list', async () => {
  const [first, second] = await seedTexts(['Pencil and pencil', 'a PENCIL', 'unrelated'])
  await find('pencil')
  await expect(results()).toHaveCount(3)
  await expect.poll(selectedIds).toEqual([first])

  await editor.page.keyboard.press('Shift+Enter')
  await expect.poll(selectedIds).toEqual([second])
  await editor.page.keyboard.press('ControlOrMeta+Shift+f')
  await expect.poll(selectedIds).toEqual([first])
  await editor.page.keyboard.press('ControlOrMeta+Shift+d')
  await expect.poll(selectedIds).toEqual([second])
  await results().first().click()
  await expect.poll(selectedIds).toEqual([first])

  await field().press('Escape')
  await expect(panel()).toBeHidden()
})

test('marks every match on the canvas, the current one in its own color', async () => {
  const [first] = await seedTexts([
    'Pencil and pencil',
    'a PENCIL',
    'große pencil',
    'a turned pencil'
  ])
  await find('pencil')
  await expect(results()).toHaveCount(5)
  // Rows can be listed before the search selects the first match and moves the view to it.
  await expect.poll(selectedIds).toEqual([first])
  await editor.page.evaluate(() => window.openPencil?.getStore?.()?.clearSelection())
  await showView(editor.page, { panX: 0, panY: 0, zoom: 1 })
  await waitForSettledScene(editor.page)
  expect(await editor.canvas.screenshotCanvasRegion(360, 280)).toMatchSnapshot('marks.png', {
    maxDiffPixelRatio: 0.002
  })
})

test('finds layers by name and narrows them to a type', async () => {
  const [first] = await seedTexts(['Pencil', 'unrelated'])
  const card = await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    const parent = store?.graph.getNode(id)?.parentId
    if (!store || !parent) throw new Error('No card')
    store.renameNode(parent, 'Pencil card')
    return parent
  }, first)
  await find('pencil')
  await expect(results()).toHaveCount(2)
  await panel().getByRole('button', { name: 'Find options' }).click()
  await editor.page.getByRole('menuitemradio', { name: 'Frame / Group' }).click()
  await expect(results()).toHaveCount(1)
  await expect.poll(selectedIds).toEqual([card])
})

test('replaces one match and goes to the next, or all of them in one undo step', async () => {
  const ids = await seedTexts(['Pencil and pencil', 'a PENCIL'])
  await find('pencil')
  await panel().getByRole('button', { name: 'Find options' }).click()
  await editor.page.getByRole('menuitemcheckbox', { name: 'Replace' }).click()
  await expect(panel().getByRole('textbox', { name: 'Replace with' })).toBeFocused()
  await editor.page.keyboard.type('pen')
  await panel().getByRole('button', { name: 'Replace', exact: true }).click()
  await expect.poll(() => textsOf(ids)).toEqual(['Pen and pencil', 'a PENCIL'])

  await panel().getByRole('button', { name: 'Replace all' }).click()
  await expect.poll(() => textsOf(ids)).toEqual(['Pen and pen', 'a PEN'])
  await editor.canvas.undo()
  await expect.poll(() => textsOf(ids)).toEqual(['Pen and pencil', 'a PENCIL'])
})
