import { CanvasHelper } from '#tests/helpers/canvas'
import { specDriver } from '#tests/helpers/canvas/spec-driver'
import { expect, test } from '#tests/helpers/chat/fixture'
import { documentState, previewKey, setupCanvas } from '#tests/helpers/chat/render-preview'
import { installRenderStream } from '#tests/helpers/chat/render-stream'

const markdown =
  '# Streaming spec\n\nThe first paragraph streams **in place** as the model writes it.\n\n' +
  '- One\n- Two\n- Three'

/** How many blocks each spec on the page draws. */
async function specBlocks(specs: ReturnType<typeof specDriver>) {
  return (await specs.specs()).map((spec) => spec.blocks.length)
}

test('draws a new spec as its Markdown streams, then places it once', async ({
  configuredChat: chat
}) => {
  await setupCanvas(chat.page)
  const specs = specDriver(() => chat.page)
  const stream = await installRenderStream(chat.page, {
    tool: 'create_spec',
    input: { x: 80, y: 80, width: 420, markdown },
    pauseAfter: ['**in place', '- One']
  })
  try {
    await chat.submit('Write a spec')
    await expect.poll(() => stream.evaluate((s) => s.ready())).toBe(true)
    await stream.evaluate((s) => s.advance())
    await expect.poll(() => previewKey(chat.page)).not.toBe('')
    expect(await documentState(chat.page)).toEqual({ children: [], undo: false })

    const first = await previewKey(chat.page)
    await stream.evaluate((s) => s.advance())
    await expect.poll(() => previewKey(chat.page)).not.toBe(first)
    expect(await documentState(chat.page)).toEqual({ children: [], undo: false })

    await stream.evaluate((s) => s.complete())
    await expect(chat.assistantMessage()).toContainText('Rendered.')
    await expect.poll(() => previewKey(chat.page)).toBe('')
    expect(await specBlocks(specs)).toEqual([3])
  } finally {
    await stream.evaluate((s) => s.dispose())
    await stream.dispose()
  }
})

test("draws set_spec's Markdown over the spec it rewrites before it changes", async ({
  configuredChat: chat
}) => {
  await setupCanvas(chat.page)
  const specs = specDriver(() => chat.page)
  // A new spec starts as one heading.
  const specId = await chat.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Editor unavailable')
    const { spec } = store.createSpec(store.state.currentPageId, { x: 80, y: 80 })
    store.clearSelection()
    store.undo.clear()
    return spec.id
  })
  const stream = await installRenderStream(chat.page, {
    tool: 'set_spec',
    input: { id: specId, markdown },
    pauseAfter: ['**in place']
  })
  try {
    await chat.submit('Rewrite the spec')
    await expect.poll(() => stream.evaluate((s) => s.ready())).toBe(true)
    await stream.evaluate((s) => s.advance())
    await expect.poll(() => previewKey(chat.page)).not.toBe('')
    expect(await documentState(chat.page)).toEqual({ children: [specId], undo: false })
    expect(await specBlocks(specs)).toEqual([1])

    await stream.evaluate((s) => s.complete())
    await expect(chat.assistantMessage()).toContainText('Rendered.')
    await expect.poll(() => previewKey(chat.page)).toBe('')
    expect(await specBlocks(specs)).toEqual([3])
  } finally {
    await stream.evaluate((s) => s.dispose())
    await stream.dispose()
  }
})

test('draws a <Spec> written in render JSX as its Markdown streams', async ({
  configuredChat: chat
}) => {
  await setupCanvas(chat.page)
  const specs = specDriver(() => chat.page)
  const stream = await installRenderStream(chat.page, {
    jsx: `<Spec x={80} y={80} markdown={${JSON.stringify(markdown)}} />`,
    pauseAfter: ['**in place', '- One']
  })
  try {
    await chat.submit('Write a spec')
    await expect.poll(() => stream.evaluate((s) => s.ready())).toBe(true)
    await stream.evaluate((s) => s.advance())
    await expect.poll(() => previewKey(chat.page)).not.toBe('')
    expect(await documentState(chat.page)).toEqual({ children: [], undo: false })
    // The Markdown written so far, bold closed: the canvas draws it, not only a preview entry.
    const canvas = new CanvasHelper(chat.page)
    await canvas.waitForRender()
    expect(await canvas.screenshotCanvasRegion(640, 400)).toMatchSnapshot(
      'spec-streaming-partial.png'
    )

    const first = await previewKey(chat.page)
    await stream.evaluate((s) => s.advance())
    await expect.poll(() => previewKey(chat.page)).not.toBe(first)

    await stream.evaluate((s) => s.complete())
    await expect(chat.assistantMessage()).toContainText('Rendered.')
    await expect.poll(() => previewKey(chat.page)).toBe('')
    expect(await specBlocks(specs)).toEqual([3])
  } finally {
    await stream.evaluate((s) => s.dispose())
    await stream.dispose()
  }
})
