import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear()

// Each test opens the Code tab from the Spec section on the Design tab.
test.beforeEach(async () => {
  await editor.page.getByTestId('properties-tab-design').click()
})

function codeEditor() {
  return editor.page.locator('[data-slot="code-editor"] .cm-content')
}

/** Places a spec of `markdown` and selects it, as dropping a Markdown file does. */
function placeSpec(markdown: string): Promise<string> {
  return editor.page.evaluate(async (text) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const spec = await store.placeSpecMarkdown(store.state.currentPageId, { x: 0, y: 0 }, text)
    store.select([spec.id])
    return spec.id
  }, markdown)
}

/** The words each block of the spec shows, in order. */
function blockTexts(specId: string): Promise<string[]> {
  return editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return store.graph.getChildren(id).map((layer) => layer.text)
  }, specId)
}

test("a spec's Markdown edits live in the Code tab, as one undo step", async () => {
  const specId = await placeSpec('# Title\n\nWords\n')
  await editor.page.getByTestId('spec-edit-markdown').click()
  await expect(editor.page.getByTestId('code-panel-source')).toHaveText('Markdown')
  await expect(codeEditor()).toContainText('# Title')

  await codeEditor().click()
  await editor.page.keyboard.press('ControlOrMeta+End')
  await editor.page.keyboard.type('\n\nMore words')
  await expect.poll(() => blockTexts(specId)).toEqual(['Title', 'Words', 'More words'])
  await editor.page.keyboard.type(', typed on')
  await expect.poll(() => blockTexts(specId)).toEqual(['Title', 'Words', 'More words, typed on'])

  // The whole session goes back in one step.
  await editor.page.evaluate(() => window.openPencil?.getStore?.().undoAction())
  await expect.poll(() => blockTexts(specId)).toEqual(['Title', 'Words'])
})

test("an edit of the spec from elsewhere comes into the Code tab's Markdown", async () => {
  const specId = await placeSpec('# Title\n\nWords\n')
  await editor.page.getByTestId('spec-edit-markdown').click()
  await expect(codeEditor()).toContainText('Words')
  await editor.page.evaluate(
    (id) => window.openPencil?.getStore?.().setSpecMarkdown(id, '# Title\n\nChanged elsewhere\n'),
    specId
  )
  await expect(codeEditor()).toContainText('Changed elsewhere')
})

test('typing :: completes the blocks a spec draws', async () => {
  await placeSpec('# Title\n')
  await editor.page.getByTestId('spec-edit-markdown').click()
  await codeEditor().click()
  await editor.page.keyboard.press('ControlOrMeta+End')
  await editor.page.keyboard.type('\n\n::ins')
  await expect(editor.page.locator('.cm-tooltip-autocomplete')).toContainText('instance')
})

test('a token completes the document variables and a table its collections', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const palette = store.graph.createCollection('Palette')
    store.graph.createVariable('brand/ink', 'COLOR', palette.id, { r: 0, g: 0, b: 0, a: 1 })
  })
  await placeSpec('# Title\n')
  await editor.page.getByTestId('spec-edit-markdown').click()
  await codeEditor().click()
  await editor.page.keyboard.press('ControlOrMeta+End')
  const completions = editor.page.locator('.cm-tooltip-autocomplete')
  await editor.page.keyboard.type('\n\nInk is :tok')
  await expect(completions).toContainText(':token')
  await editor.page.keyboard.press('Enter')
  await editor.page.keyboard.type('brand')
  await expect(completions).toContainText('brand/ink')
  await editor.page.keyboard.press('Escape')
  await editor.page.keyboard.press('ControlOrMeta+End')
  await editor.page.keyboard.type('\n\n::tokens{collection="Pal')
  await expect(completions).toContainText('Palette')
})

test('the block around the cursor marks the layer that draws it on the canvas', async () => {
  const specId = await placeSpec('# Title\n\nWords\non two lines\n\n- one\n- two\n')
  await editor.page.getByTestId('spec-edit-markdown').click()
  await expect(codeEditor()).toContainText('on two lines')
  const layers = await editor.page.evaluate(
    (id) =>
      window.openPencil
        ?.getStore?.()
        .graph.getChildren(id)
        .map((layer) => layer.id) ?? [],
    specId
  )
  const marked = () =>
    editor.page.evaluate(() => window.openPencil?.getStore?.().state.codeFocusNodeId ?? null)

  await codeEditor().getByText('on two lines').click()
  await expect.poll(marked).toBe(layers[1])
  await editor.page.keyboard.press('ControlOrMeta+Home')
  await expect.poll(marked).toBe(layers[0])
  await editor.page.keyboard.press('ControlOrMeta+End')
  await editor.page.keyboard.press('ArrowUp')
  await expect.poll(marked).toBe(layers[2])

  // A block typed in marks its layer once the spec draws it.
  await editor.page.keyboard.press('ControlOrMeta+End')
  await editor.page.keyboard.type('\n> A quote')
  const quote = async () => {
    const ids = await editor.page.evaluate(
      (id) =>
        window.openPencil
          ?.getStore?.()
          .graph.getChildren(id)
          .map((layer) => layer.id) ?? [],
      specId
    )
    return ids.length === 4 ? ids[3] : null
  }
  await expect.poll(quote).not.toBeNull()
  await expect.poll(async () => (await marked()) === (await quote())).toBe(true)
})
