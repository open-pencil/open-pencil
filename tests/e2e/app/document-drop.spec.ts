import { readFile } from 'node:fs/promises'

import type { Page } from '@playwright/test'

import { repoPath } from '@open-pencil/test-support/paths'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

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

  await expect(page.getByText('Could not open “notes.txt”', { exact: false })).toBeVisible()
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

test('an SVG chosen with Place stays on its starting page while it loads', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const pages = page.getByTestId('pages-item')
  const rows = page.getByTestId('pages-row')
  await page.getByTestId('pages-add').click()
  await expect(pages).toHaveCount(2)
  await pages.first().click()
  await expect(rows.first()).toHaveAttribute('data-active', 'true')

  const read = await page.evaluateHandle(() => {
    const original = Blob.prototype.text
    const started = Promise.withResolvers<true>()
    const ready = Promise.withResolvers<true>()
    Blob.prototype.text = function () {
      if (!(this instanceof File) || this.name !== 'queued-art.svg') return original.call(this)
      Blob.prototype.text = original
      started.resolve(true)
      return ready.promise.then(() => original.call(this))
    }
    return {
      started: started.promise,
      finish() {
        Blob.prototype.text = original
        ready.resolve(true)
      }
    }
  })

  try {
    await page.getByTestId('menubar-file').click()
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('menuitem', { name: 'Place…' }).click()
    await (
      await chooser
    ).setFiles({
      name: 'queued-art.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(
        '<svg width="20" height="20"><rect width="20" height="20" fill="red"/></svg>'
      )
    })
    await read.evaluate((reading) => reading.started)
    await pages.last().click()
    await expect(rows.last()).toHaveAttribute('data-active', 'true')
    await read.evaluate((reading) => reading.finish())

    await expect
      .poll(() =>
        page.evaluate(() => {
          const store = window.openPencil?.getStore?.()
          return store?.graph
            .getPages()
            .map((item) =>
              store.graph.getChildren(item.id).some((node) => node.name === 'queued-art')
            )
        })
      )
      .toEqual([true, false])
    await expect(rows.last()).toHaveAttribute('data-active', 'true')
    await pages.first().click()
    await expect(page.getByTestId('layers-item').filter({ hasText: 'queued-art' })).toBeVisible()
  } finally {
    await read.evaluate((reading) => reading.finish())
    await read.dispose()
  }
})
