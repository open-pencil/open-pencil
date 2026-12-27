import { expect, test } from '#tests/helpers/chat/fixture'

test('a call to an outside tool waits for Allow, then the reply goes on', async ({
  configuredChat: chat
}) => {
  const { page } = chat
  await chat.submit('Use the outside tool')
  const call = page.locator('[data-slot="chat-tool-call"][data-tool-state="approval"]')
  await expect(call).toContainText('Create Issue')
  // What the call would send is open while the person decides.
  await expect(call).toContainText('Pricing page overflows on mobile')

  await page.getByTestId('chat-tool-allow').click()
  await expect(chat.assistantMessage()).toContainText('Filed DES-12.')
  await expect(page.locator('[data-slot="chat-tool-call"]')).toHaveAttribute(
    'data-tool-state',
    'done'
  )
  await expect(page.getByTestId('chat-tool-allow')).toHaveCount(0)
})

test('a denied call does not run, and the reply says so', async ({ configuredChat: chat }) => {
  const { page } = chat
  await chat.submit('Use the outside tool')
  await page.getByTestId('chat-tool-deny').click()
  await expect(chat.assistantMessage()).toContainText('I did not file it.')
  await expect(page.locator('[data-slot="chat-tool-call"]')).toHaveAttribute(
    'data-tool-state',
    'denied'
  )
})
