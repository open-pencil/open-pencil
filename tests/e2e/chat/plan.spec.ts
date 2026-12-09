import { CanvasHelper } from '#tests/helpers/canvas'
import { layerDriver } from '#tests/helpers/canvas/layers'
import { specDriver } from '#tests/helpers/canvas/spec-driver'
import { expect, test } from '#tests/helpers/chat/fixture'
import { injectToolLoopTransport, lastModelRequest } from '#tests/helpers/chat/tool-loop'

test('Plan mode writes the plan as a spec, and Build sends it back as the person edited it', async ({
  configuredChat: chat,
  page
}) => {
  const canvas = new CanvasHelper(page)
  const specs = specDriver(() => page)
  const layers = layerDriver(() => page)
  await injectToolLoopTransport(page)

  await page.getByRole('combobox', { name: 'Mode: Build' }).click()
  await page.getByRole('option', { name: /^Plan/ }).click()
  await chat.submit('Plan a card')

  // The plan is a spec on the canvas, and nothing else changed.
  const plan = page.getByTestId('chat-plan')
  await expect(plan).toBeVisible()
  const [spec] = await specs.specs()
  if (!spec) throw new Error('No plan spec')
  expect(spec.markdown).toContain('1. Add a card')
  expect(await layers.names()).not.toContain('Card')
  await expect(page.getByRole('combobox', { name: 'Mode: Plan' })).toBeVisible()

  // The person rewrites the plan on the canvas before building it.
  await specs.setMarkdown(spec.id, '# Plan\n\n1. Add a pricing card\n')
  await plan.getByRole('button', { name: 'Build' }).click()

  // Build leaves Plan mode, names the spec, and gives the model the plan as it reads now.
  await expect(page.getByRole('combobox', { name: 'Mode: Build' })).toBeVisible()
  await expect(
    chat.userMessage().locator('[data-slot="chat-reference"][data-reference-kind="node"]')
  ).toBeVisible()
  await expect(chat.userMessage()).not.toContainText('Add a pricing card')
  await expect.poll(() => layers.names()).toContain('Card')
  const request = await lastModelRequest(page)
  expect(request).toContain('1. Add a pricing card')
  expect(request).not.toContain('1. Add a card')
  canvas.assertNoErrors()
})
