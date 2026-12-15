import { test, expect } from '#tests/helpers/chat/fixture'

test('recovering an unsaved document restores its selected conversation automatically', async ({
  configuredChat: chat,
  page
}) => {
  await page.evaluate(async () => {
    const editor = window.openPencil?.getStore?.()
    if (!editor) throw new Error('Missing editor')
    editor.createShape('RECTANGLE', 100, 100, 200, 100)
    await editor.persistRecoveryNow()
  })
  await chat.submit('Conversation belonging to recovered document')
  await expect(chat.assistantMessage()).toBeVisible()
  // Switching conversations forces a durable flush; choose the original before reload.
  await page.getByRole('button', { name: 'New chat', exact: true }).click()
  await page.getByRole('button', { name: 'Conversation history', exact: true }).click()
  await page
    .getByRole('button', { name: 'Conversation belonging to recovered document', exact: true })
    .click()
  // Leaving keeps the unsaved copy, which Home lists to open again.
  page.once('dialog', (dialog) => dialog.accept())
  await page.goto('/?recent-files')
  const kept = page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
  await expect(kept).toHaveCount(1)
  await kept.locator('[data-slot="trigger"]').click()
  await chat.chatTab.click()
  await expect(chat.userMessage()).toContainText('Conversation belonging to recovered document')
  await expect(chat.assistantMessage()).toBeVisible()
  await expect(page.getByTestId('chat-title')).toHaveText(
    'Conversation belonging to recovered document'
  )
})
