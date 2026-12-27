import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { specDriver } from '#tests/helpers/canvas/spec-driver'

const editor = useEditorSetupWithClear()
const spec = specDriver(() => editor.page)

// Each test opens the Code tab from the Spec section on the Design tab.
test.beforeEach(async () => {
  await editor.page.getByTestId('properties-tab-design').click()
})

function codeEditor() {
  return editor.page.locator('[data-slot="code-editor"] .cm-content')
}

function completions() {
  return editor.page.locator('.cm-tooltip-autocomplete')
}

/** Places a spec of `markdown` and opens its Markdown in the Code tab, the caret at its end. */
async function openMarkdown(markdown: string): Promise<string> {
  const specId = await spec.place(markdown)
  await editor.page.getByTestId('spec-edit-markdown').click()
  await expect(editor.page.getByTestId('code-panel-source')).toHaveText('Markdown')
  // The spec's own Markdown, not what the panel showed before it switched.
  await expect(codeEditor()).toContainText(markdown.split('\n')[0])
  return specId
}

async function typeAtEnd(text: string) {
  await codeEditor().click()
  await editor.page.keyboard.press('ControlOrMeta+End')
  await editor.page.keyboard.type(text)
}

async function texts(specId: string): Promise<string[]> {
  return (await spec.blocks(specId)).map((block) => block.text)
}

test("a spec's Markdown edits live in the Code tab, as one undo step", async () => {
  const specId = await openMarkdown('# Title\n\nWords\n')
  await expect(codeEditor()).toContainText('# Title')
  await typeAtEnd('\n\nMore words')
  await expect.poll(() => texts(specId)).toEqual(['Title', 'Words', 'More words'])
  await editor.page.keyboard.type(', typed on')
  await expect.poll(() => texts(specId)).toEqual(['Title', 'Words', 'More words, typed on'])

  // The whole session goes back in one step.
  await spec.undo()
  await expect.poll(() => texts(specId)).toEqual(['Title', 'Words'])
})

test("an edit of the spec from elsewhere comes into the Code tab's Markdown", async () => {
  const specId = await openMarkdown('# Title\n\nWords\n')
  await expect(codeEditor()).toContainText('Words')
  await spec.setMarkdown(specId, '# Title\n\nChanged elsewhere\n')
  await expect(codeEditor()).toContainText('Changed elsewhere')
})

test('typing :: completes the blocks a spec draws', async () => {
  await openMarkdown('# Title\n')
  await typeAtEnd('\n\n::ins')
  await expect(completions()).toContainText('instance')
})

test('a token completes the document variables and a table its collections', async () => {
  await spec.addColorVariable('Palette', 'brand/ink', { r: 0, g: 0, b: 0 })
  await openMarkdown('# Title\n')
  await typeAtEnd('\n\nInk is :tok')
  await expect(completions()).toContainText(':token')
  // CodeMirror ignores Enter for a moment after its list opens, and an ignored Enter starts a new
  // line, so the token is typed whole and its name completed.
  await editor.page.keyboard.press('Escape')
  await editor.page.keyboard.type('en{name="brand')
  await expect(completions()).toContainText('brand/ink')
  await editor.page.keyboard.press('Escape')
  await editor.page.keyboard.press('ControlOrMeta+End')
  await editor.page.keyboard.type('\n\n::tokens{collection="Pal')
  await expect(completions()).toContainText('Palette')
})

test('the block around the cursor marks the layer that draws it on the canvas', async () => {
  const specId = await openMarkdown('# Title\n\nWords\non two lines\n\n- one\n- two\n')
  await expect(codeEditor()).toContainText('on two lines')
  const [title, words, list] = (await spec.blocks(specId)).map((block) => block.id)

  await codeEditor().getByText('on two lines').click()
  await expect.poll(() => spec.codeFocus()).toBe(words)
  await editor.page.keyboard.press('ControlOrMeta+Home')
  await expect.poll(() => spec.codeFocus()).toBe(title)
  await editor.page.keyboard.press('ControlOrMeta+End')
  await editor.page.keyboard.press('ArrowUp')
  await expect.poll(() => spec.codeFocus()).toBe(list)

  // A block typed in marks its layer once the spec draws it.
  await editor.page.keyboard.press('ControlOrMeta+End')
  await editor.page.keyboard.type('\n> A quote')
  const quote = async () => (await spec.blocks(specId)).at(3)?.id ?? null
  await expect.poll(quote).not.toBeNull()
  await expect.poll(async () => (await spec.codeFocus()) === (await quote())).toBe(true)
})

test('Markdown typed for one spec is applied to it, though another spec is selected before', async () => {
  const second = await spec.place('# Second\n', { x: 900, y: 0 }, false)
  const first = await openMarkdown('# First\n')
  await typeAtEnd('\n\nTyped for the first')
  // Selected at once, before the typing would apply.
  await spec.select(second)
  await expect.poll(() => texts(first)).toEqual(['First', 'Typed for the first'])
  await expect.poll(() => texts(second)).toEqual(['Second'])
  await expect(codeEditor()).toContainText('# Second')
  await expect(codeEditor()).not.toContainText('Typed for the first')
})

test("typing still being applied keeps another block's change made elsewhere", async () => {
  const specId = await openMarkdown('# Title\n\nWords\n')
  await expect(codeEditor()).toContainText('Words')
  await codeEditor().getByText('Words').click()
  await editor.page.keyboard.press('End')
  await editor.page.keyboard.type(' typed here')
  // Before the typing applies, as a collaborator's edit of the title would arrive.
  await spec.setMarkdown(specId, '# Title changed elsewhere\n\nWords\n')
  await expect.poll(() => texts(specId)).toEqual(['Title changed elsewhere', 'Words typed here'])
  await expect(codeEditor()).toContainText('# Title changed elsewhere')
  await expect(codeEditor()).toContainText('Words typed here')
})

test('Markdown its spec refuses stays with that spec, though another is selected, until edited', async () => {
  const second = await spec.place('# Second\n', { x: 900, y: 0 }, false)
  const first = await openMarkdown('# First\n')
  await codeEditor().click()
  await editor.page.keyboard.press('ControlOrMeta+End')
  // Past the length a spec's Markdown may have.
  await editor.page.keyboard.insertText('x'.repeat(1_000_001))
  await spec.select(second)
  await expect(editor.page.getByTestId('code-panel-error')).toContainText('at most', {
    timeout: 15_000
  })
  await expect(codeEditor()).not.toContainText('# Second')
  await expect.poll(() => texts(first)).toEqual(['First'])
  await expect.poll(() => texts(second)).toEqual(['Second'])

  // Taking the extra text out applies to the first spec, then the panel shows the second.
  await editor.page.keyboard.press('ControlOrMeta+a')
  await editor.page.keyboard.type('# First, edited\n')
  await expect.poll(() => texts(first)).toEqual(['First, edited'])
  await expect(codeEditor()).toContainText('# Second')
})
