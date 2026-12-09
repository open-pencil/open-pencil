import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'
import { documentState, previewKey, setupCanvas } from '#tests/helpers/chat/render-preview'
import { installRenderStream } from '#tests/helpers/chat/render-stream'

const markdown =
  '# Streaming spec\n\nThe first paragraph streams **in place** as the model writes it.\n\n' +
  '- One\n- Two\n- Three'

/** How many blocks the page's spec draws, or null when the page holds none. */
function specBlocks(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Editor unavailable')
    const spec = store.graph.getChildren(store.state.currentPageId).find((n) => n.type === 'SPEC')
    return spec ? store.graph.getChildren(spec.id).length : null
  })
}

test('draws a new spec as its Markdown streams, then places it once', async ({
  configuredChat: chat
}) => {
  await setupCanvas(chat.page)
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
    expect(await specBlocks(chat.page)).toBe(3)
  } finally {
    await stream.evaluate((s) => s.dispose())
    await stream.dispose()
  }
})

test("draws set_spec's Markdown over the spec it rewrites before it changes", async ({
  configuredChat: chat
}) => {
  await setupCanvas(chat.page)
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
    expect(await specBlocks(chat.page)).toBe(1)

    await stream.evaluate((s) => s.complete())
    await expect(chat.assistantMessage()).toContainText('Rendered.')
    await expect.poll(() => previewKey(chat.page)).toBe('')
    expect(await specBlocks(chat.page)).toBe(3)
  } finally {
    await stream.evaluate((s) => s.dispose())
    await stream.dispose()
  }
})
