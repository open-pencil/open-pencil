import type { Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { expect, test } from '#tests/helpers/chat/fixture'
import { injectToolLoopTransport } from '#tests/helpers/chat/tool-loop'

/** How many specs, and frames named `Card`, the document holds. */
const layers = (page: Page) =>
  page.evaluate(() => {
    const graph = window.openPencil?.getStore?.().graph
    const nodes = graph ? [...graph.nodes.values()] : []
    return {
      specs: nodes.filter((node) => node.type === 'SPEC').length,
      cards: nodes.filter((node) => node.name === 'Card').length
    }
  })

test('Plan mode writes the plan as a spec, and Build sends it back as the person edited it', async ({
  configuredChat: chat,
  page
}) => {
  const canvas = new CanvasHelper(page)
  await injectToolLoopTransport(page)

  await page.getByRole('combobox', { name: 'Mode: Build' }).click()
  await page.getByRole('option', { name: /^Plan/ }).click()
  await chat.submit('Plan a card')

  // The plan is a spec on the canvas, and nothing else changed.
  const plan = page.getByTestId('chat-plan')
  await expect(plan).toBeVisible()
  expect(await layers(page)).toEqual({ specs: 1, cards: 0 })
  await expect(page.getByRole('combobox', { name: 'Mode: Plan' })).toBeVisible()

  await plan.getByRole('button', { name: 'Build' }).click()

  // Build leaves Plan mode, names the spec, and gives the model the plan as it reads now.
  await expect(page.getByRole('combobox', { name: 'Mode: Build' })).toBeVisible()
  await expect(chat.userMessage()).toContainText('Build the plan in')
  await expect(chat.userMessage()).not.toContainText('Add a card')
  await expect(page.getByTestId('chat-message-assistant')).toHaveCount(2)
  const request = await page.evaluate(() => document.documentElement.dataset.lastModelRequest)
  expect(request).toContain('1. Add a card')
  expect(await layers(page)).toEqual({ specs: 1, cards: 1 })
  canvas.assertNoErrors()
})
