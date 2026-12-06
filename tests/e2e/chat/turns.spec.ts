import type { Page } from '@playwright/test'

import type * as IdbModule from '@/app/ai/chat/history/idb'
import type * as MetadataModule from '@/app/ai/chat/metadata'

import { CanvasHelper } from '#tests/helpers/canvas'
import { expect, test } from '#tests/helpers/chat/fixture'
import { injectToolLoopTransport } from '#tests/helpers/chat/tool-loop'
import { pageModule } from '#tests/helpers/runner/browser/handle'

const cardCount = (page: Page) =>
  page.evaluate(() => {
    const graph = window.openPencil?.getStore?.().graph
    return graph ? [...graph.nodes.values()].filter((node) => node.name === 'Card').length : -1
  })

test('reverting a reply undoes its edits, marks it, saves the chat, and tells the model', async ({
  configuredChat: chat,
  page
}) => {
  const canvas = new CanvasHelper(page)
  await injectToolLoopTransport(page)

  await chat.submit('Add a card')
  await expect(chat.assistantMessage()).toContainText('Done')
  expect(await cardCount(page)).toBe(1)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
  await page.getByRole('tab', { name: 'Tool access', exact: true }).click()
  const search = page.getByRole('searchbox', { name: 'Search tools' })
  await search.fill('render')
  const render = page.locator('[data-item="render"]')
  await expect(render).toContainText('Calls: 1')
  await page.getByTestId('app-settings-done').click()
  const savedUsage = (await page.context().storageState()).origins
    // eslint-disable-next-line @open-pencil/runtime/no-direct-storage-access -- Playwright storage snapshot, not browser storage access.
    .flatMap((origin) => origin.localStorage)
    .find((entry) => entry.name === 'open-pencil:tools:usage')
  expect(savedUsage?.value).toContain('"render":1')

  const content = chat.assistantMessage().locator('[data-slot="chat-reply-content"]')
  await chat.assistantMessage().getByTestId('chat-revert-turn').click()
  expect(await cardCount(page)).toBe(0)
  await expect(content).toHaveAttribute('data-reverted', 'true')

  // Restore redoes the edits, then reverting again leaves the reply marked.
  await chat.assistantMessage().getByTestId('chat-restore-turn').click()
  expect(await cardCount(page)).toBe(1)
  await expect(content).toHaveAttribute('data-reverted', 'false')
  await chat.assistantMessage().getByTestId('chat-revert-turn').click()
  expect(await cardCount(page)).toBe(0)

  await chat.submit('Try something else')
  await expect(page.getByTestId('chat-message-assistant')).toHaveCount(2)
  await expect(chat.assistantMessage()).toContainText('Done')
  const request = await page.evaluate(() => document.documentElement.dataset.lastModelRequest)
  // The note names the undone call by its tool.
  expect(request).toContain('- render (')
  // The note is for the model only.
  await expect(chat.userMessage()).toHaveText('Try something else')
  // The second reply's edits closed Redo, so the first reply is marked instead.
  await expect(
    page.getByTestId('chat-message-assistant').first().locator('[data-slot="chat-turn-reverted"]')
  ).toBeVisible()

  // Saving the conversation, which every send and the revert trigger, must not fail.
  canvas.assertNoErrors()

  // The mark is stored with the conversation; wait for the save before reloading drops it.
  const idbModule = await pageModule<typeof IdbModule>(page, '/src/app/ai/chat/history/idb.ts')
  const metadataModule = await pageModule<typeof MetadataModule>(
    page,
    '/src/app/ai/chat/metadata.ts'
  )
  await expect
    .poll(() =>
      idbModule.evaluate(
        async ({ createConversationStore }, { metadataModule: { undoOf } }) => {
          const store = createConversationStore()
          const [latest] = await store.list(undefined)
          const conversation = latest ? await store.read(latest.id) : null
          return (
            conversation?.messages.some(
              (entry) => (undoOf(entry.message)?.undone.length ?? 0) > 0
            ) ?? false
          )
        },
        { metadataModule }
      )
    )
    .toBe(true)
  await page.reload()
  await canvas.waitForInit()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
  await page.getByRole('tab', { name: 'Tool access', exact: true }).click()
  await search.fill('render')
  await expect(render).toContainText('Calls: 2')
  await page.getByTestId('app-settings-done').click()
  await chat.chatTab.click()
  await page.getByRole('button', { name: 'Conversation history', exact: true }).click()
  await page.getByRole('button', { name: 'All documents', exact: true }).click()
  await page.getByRole('button', { name: /Add a card/ }).click()
  await expect(
    page.getByTestId('chat-message-assistant').first().locator('[data-slot="chat-turn-reverted"]')
  ).toBeVisible()
})
