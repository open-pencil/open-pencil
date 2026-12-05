import { readFile } from 'node:fs/promises'

import type { Page } from '@playwright/test'

import { expectDefined } from '@open-pencil/test-support/assert'
import { repoPath } from '@open-pencil/test-support/paths'

import { allowAppBoot, expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { layerDriver } from '#tests/helpers/canvas/layers'
import { getUndoLabel } from '#tests/helpers/code-panel'
import { holdPlacementRead } from '#tests/helpers/files/placement'
import { addPages, currentPageName, visitPage } from '#tests/helpers/pages'

/** Drops files on the canvas the way a drag from the desktop delivers them. */
async function dropOnCanvas(page: Page, files: Array<{ name: string; bytes: number[] }>) {
  await page.getByTestId('canvas-element').evaluate((canvas, dropped) => {
    const bounds = canvas.getBoundingClientRect()
    const transfer = new DataTransfer()
    for (const { name, bytes } of dropped)
      transfer.items.add(new File([new Uint8Array(bytes)], name))
    const options = {
      bubbles: true,
      cancelable: true,
      clientX: bounds.left + 200,
      clientY: bounds.top + 200,
      dataTransfer: transfer
    }
    canvas.dispatchEvent(new DragEvent('dragover', options))
    canvas.dispatchEvent(new DragEvent('drop', options))
  }, files)
}

test('a document dropped on the canvas opens in a new tab', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const tabs = page.getByRole('tablist').filter({ has: page.getByTestId('tabbar-tab') })

  const bytes = [...(await readFile(repoPath('tests/fixtures/circle-text.fig')))]
  await dropOnCanvas(page, [{ name: 'circle-text.fig', bytes }])

  await expect(tabs.getByRole('tab').last()).toContainText('circle-text')
  await expect(tabs.getByRole('tab').last()).toHaveAttribute('aria-selected', 'true')
})

test('a dropped file that is neither a document nor an image reports that it cannot open', async ({
  page
}) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const tabs = page.getByRole('tablist').filter({ has: page.getByTestId('tabbar-tab') })

  await dropOnCanvas(page, [{ name: 'notes.txt', bytes: [...new TextEncoder().encode('hello')] }])

  const alert = page
    .locator('[data-slot="toast"][data-tone="error"]')
    .filter({ hasText: 'notes.txt' })
  await expect(alert).toBeVisible()
  await expect(tabs.getByRole('tab')).toHaveCount(1)
})

test('a design token file dropped on the canvas opens the variables import', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const tokens = { color: { $type: 'color', brand: { $value: '#2563eb' } } }

  await dropOnCanvas(page, [
    { name: 'brand.tokens.json', bytes: [...new TextEncoder().encode(JSON.stringify(tokens))] }
  ])

  await expect(page.getByRole('dialog', { name: 'Import design tokens' })).toBeVisible()
  await expect(page.getByText('Could not open', { exact: false })).toHaveCount(0)
  // The modal dialog hides the tab bar from the accessibility tree, so tabs are counted by id.
  await expect(page.getByTestId('tabbar-tab')).toHaveCount(1)
})

test('an SVG dropped on the canvas is placed, not opened as a document', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const tabs = page.getByRole('tablist').filter({ has: page.getByTestId('tabbar-tab') })
  const tabName = (await tabs.getByRole('tab').first().textContent()) ?? ''
  const svg = '<svg width="20" height="20"><rect width="20" height="20" fill="#f00"/></svg>'

  await dropOnCanvas(page, [{ name: 'mark.svg', bytes: [...new TextEncoder().encode(svg)] }])

  await expect(page.getByTestId('layers-item').filter({ hasText: 'mark' })).toHaveCount(1)
  await expect(page.getByText('Could not open', { exact: false })).toHaveCount(0)
  await expect(tabs.getByRole('tab')).toHaveCount(1)
  await expect(tabs.getByRole('tab').first()).toHaveText(tabName)
})

const CARD_PAGE =
  '<div style="width:160px;padding:12px;background:#e0f2fe"><p style="margin:0">Placed card</p></div>'

test('an HTML page dropped on the canvas is placed as layers, not opened as a document', async ({
  page
}) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const tabs = page.getByRole('tablist').filter({ has: page.getByTestId('tabbar-tab') })

  await dropOnCanvas(page, [{ name: 'card.html', bytes: [...new TextEncoder().encode(CARD_PAGE)] }])

  // The page's outer box, its text inside, joins the layers of the document in view.
  await expect(page.getByTestId('layers-item').filter({ hasText: 'div' })).toHaveCount(1)
  await expect(tabs.getByRole('tab')).toHaveCount(1)
})

test('File → Place… places an HTML page and an SVG in the open document', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const tabs = page.getByRole('tablist').filter({ has: page.getByTestId('tabbar-tab') })
  const svg = '<svg width="20" height="20"><rect width="20" height="20" fill="#f00"/></svg>'

  await page.getByTestId('menubar-file').click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Place…' }).click()
  await (
    await chooser
  ).setFiles([
    { name: 'card.html', mimeType: 'text/html', buffer: Buffer.from(CARD_PAGE) },
    { name: 'mark.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) }
  ])

  await expect(page.getByTestId('layers-item').filter({ hasText: 'div' })).toHaveCount(1)
  await expect(page.getByTestId('layers-item').filter({ hasText: 'mark' })).toHaveCount(1)
  await expect(tabs.getByRole('tab')).toHaveCount(1)
})

const QUEUED_SVG = '<svg width="20" height="20"><rect width="20" height="20" fill="red"/></svg>'

test('an SVG chosen with Place stays on its starting page while it loads', async ({ page }) => {
  allowAppBoot()
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const original = expectDefined(await currentPageName(page), 'starting page')
  const other = 'Other page'
  await addPages(page, [other])
  const artwork = page.getByTestId('layers-item').filter({ hasText: 'queued-art' })
  const read = await holdPlacementRead(page, 'queued-art.svg')

  try {
    await page.getByTestId('menubar-file').click()
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('menuitem', { name: 'Place…' }).click()
    await (
      await chooser
    ).setFiles({
      name: 'queued-art.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(QUEUED_SVG)
    })
    await read.evaluate((reading) => reading.started)
    await visitPage(page, other)
    await read.evaluate((reading) => reading.release())

    await expect.poll(() => getUndoLabel(page)).toBe('Place files')
    await expect.poll(() => currentPageName(page)).toBe(other)
    await expect(artwork).toHaveCount(0)
    await visitPage(page, original)
    await expect(artwork).toBeVisible()
  } finally {
    await read.evaluate((reading) => reading.dispose())
    await read.dispose()
  }
})

for (const placement of [
  {
    format: 'HTML',
    files: [{ name: 'card.html', mimeType: 'text/html', buffer: Buffer.from(CARD_PAGE) }],
    layers: ['div'],
    undoLabel: 'Paste'
  },
  {
    format: 'Markdown',
    files: [
      { name: 'first.md', mimeType: 'text/markdown', buffer: Buffer.from('# First spec') },
      { name: 'second.md', mimeType: 'text/markdown', buffer: Buffer.from('# Second spec') }
    ],
    layers: ['first', 'second'],
    undoLabel: 'Place spec'
  }
]) {
  test(`File → Place keeps delayed ${placement.format} files on their starting page`, async ({
    page
  }) => {
    allowAppBoot()
    await page.goto('/?test')
    await new CanvasHelper(page).waitForInit()
    const original = expectDefined(await currentPageName(page))
    const other = 'Another page'
    await addPages(page, [other])
    const read = await holdPlacementRead(page, placement.files[0].name, placement.layers)
    const layers = placement.layers.map((name) =>
      page.getByTestId('layers-item').filter({ hasText: name })
    )

    try {
      await page.getByTestId('menubar-file').click()
      const chooser = page.waitForEvent('filechooser')
      await page.getByRole('menuitem', { name: 'Place…' }).click()
      await (await chooser).setFiles(placement.files)
      await read.evaluate((reading) => reading.started)
      await visitPage(page, other)
      await read.evaluate((reading) => reading.release())
      await read.evaluate((reading) => reading.finished)

      await expect.poll(() => getUndoLabel(page)).toBe(placement.undoLabel)
      await expect.poll(() => currentPageName(page)).toBe(other)
      for (const layer of layers) await expect(layer).toHaveCount(0)
      await visitPage(page, original)
      for (const layer of layers) await expect(layer).toBeVisible()
    } finally {
      await read.evaluate((reading) => reading.dispose())
      await read.dispose()
    }
  })
}

test('a dropped SVG reports when its selected destination was deleted during the read', async ({
  page
}) => {
  allowAppBoot()
  await page.clock.install()
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const layers = layerDriver(() => page)
  const { frame } = await layers.frameWithChildren('Drop target', 0)
  await layers.select([frame])
  const target = page.getByTestId('layers-item').filter({ hasText: 'Drop target' })
  await expect(target).toBeVisible()

  const read = await holdPlacementRead(page, 'queued-art.svg')
  try {
    await dropOnCanvas(page, [
      { name: 'queued-art.svg', bytes: [...new TextEncoder().encode(QUEUED_SVG)] }
    ])
    await read.evaluate((reading) => reading.started)
    await page.keyboard.press('Backspace')
    await expect(target).toHaveCount(0)
    await read.evaluate((reading) => reading.release())

    const alert = page
      .locator('[data-slot="toast"][data-tone="error"]')
      .filter({ hasText: 'queued-art.svg' })
    await expect(alert).toBeVisible()
    await page.clock.fastForward(12_000)
    await expect(alert).toBeVisible()
    await alert.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(alert).toHaveCount(0)
    await expect(page.getByTestId('layers-item').filter({ hasText: 'queued-art' })).toHaveCount(0)
  } finally {
    await read.evaluate((reading) => reading.dispose())
    await read.dispose()
  }
})
