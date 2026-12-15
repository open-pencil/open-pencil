import type { Page } from '@playwright/test'

import { boxOf, buildScene, layerBox, selectLayer, settle } from '../app.ts'
import { picture, type Shot } from './shared.ts'

const card = (
  name: string,
  title: string,
  at = ''
) => `<Frame name="${name}" ${at} w={240} h={160} flex="col" gap={8} p={16} bg="#FFFFFF" rounded={12}>
  <Text size={16} weight={700} color="#18181B">${title}</Text>
  <Frame w="fill" h={8} rounded={4} bg="#E4E4E7" />
  <Frame w={140} h={8} rounded={4} bg="#E4E4E7" />
</Frame>`

/** A cart section waiting for review, and a payment screen on the page ready to build. */
async function buildCheckout(page: Page) {
  await buildScene(
    page,
    `<Section name="Cart" w={300} h={220}>${card('Your cart', 'Your cart', 'x={30} y={30}')}</Section>`,
    1
  )
  await page.evaluate(
    async (source) => {
      await window.openPencil?.test?.automation?.('tool', {
        name: 'render',
        args: { jsx: source, x: 340, y: 30 }
      })
    },
    card('Payment', 'Payment')
  )
  await settle(page)
  // The Design review preset, chosen in the dialog the page describes.
  await page.evaluate(() => window.openPencil?.getStore?.()?.clearSelection())
  await settle(page)
  await page.getByTestId('statuses-section').getByRole('button').click()
  await page.getByRole('dialog').getByRole('combobox', { name: 'Preset' }).click()
  await page.getByRole('option', { name: 'Design review' }).click()
  await page.getByTestId('statuses-apply').click()
  await page.keyboard.press('Escape')
  await settle(page)
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const [cart, payment] = store.graph.getChildren(store.state.currentPageId)
    store.setStatus([cart.id], 'in-review')
    store.setStatus([payment.id], 'ready-for-dev')
    store.centerOn(270, 140, 0.8)
  })
  await settle(page)
}

/** Every picture on this page, by name. */
export const SHOTS: Record<string, Shot> = {
  canvas: {
    window: { width: 1000, height: 480 },
    async take(page) {
      await buildCheckout(page)
      await selectLayer(page, ['Cart'])
      await page.mouse.move(1000, 80)
      await settle(page)
      const cart = await layerBox(page, ['Cart'])
      const tabs = await boxOf(page.getByRole('tab', { name: 'Design' }))
      // Down to the end of Position, below the Status section the page is about.
      const layout = await boxOf(page.getByText('Layout', { exact: true }).last())
      const size = page.viewportSize()
      if (!size) throw new Error('No window')
      const left = cart.x - 40
      const top = tabs.y - 8
      const bottom = layout.y - 14
      return picture(page, { x: left, y: top, width: size.width - left, height: bottom - top }, 0)
    }
  }
}
