import { readFileSync } from 'node:fs'

import type { Page } from '@playwright/test'

import { createDeferred } from '@open-pencil/std/async'
import { repoPath } from '@open-pencil/test-support/paths'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { openAppMenu } from '#tests/helpers/menu'

/** An S3 bucket held in memory that lists, stores, reads, and deletes objects. */
async function memoryBucket(page: Page): Promise<Map<string, Buffer>> {
  const objects = new Map<string, Buffer>()
  await page.route('https://s3.example.com/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const key = decodeURIComponent(url.pathname.replace(/^\/designs\/?/, ''))
    const prefix = url.searchParams.get('prefix')
    if (url.searchParams.get('list-type') === '2' && prefix !== null) {
      const contents = [...objects]
        .filter(([name]) => name.startsWith(prefix))
        .map(
          ([name, body]) =>
            `<Contents><Key>${name}</Key><LastModified>2026-01-02T03:04:05.000Z</LastModified><Size>${body.byteLength}</Size></Contents>`
        )
      await route.fulfill({
        contentType: 'application/xml',
        body: `<ListBucketResult><IsTruncated>false</IsTruncated>${contents.join('')}</ListBucketResult>`
      })
      return
    }
    if (request.method() === 'DELETE') {
      objects.delete(key)
      await route.fulfill({ status: 204 })
      return
    }
    if (request.method() === 'PUT') {
      objects.set(key, request.postDataBuffer() ?? Buffer.alloc(0))
      await route.fulfill({ status: 200, headers: { ETag: '"etag"' } })
      return
    }
    const body = objects.get(key)
    if (!body) {
      await route.fulfill({ status: 404 })
      return
    }
    await route.fulfill({
      status: 200,
      headers: { 'Content-Length': String(body.byteLength) },
      body: request.method() === 'HEAD' ? undefined : body
    })
  })
  return objects
}

test('configured storage lists previews through ranges before opening the document', async ({
  page
}) => {
  const fixture = readFileSync(repoPath('tests/fixtures/gold-preview.fig'))
  let fullDocumentGets = 0
  let rangeGets = 0
  await page.route('https://s3.example.com/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('list-type') === '2') {
      await route.fulfill({
        contentType: 'application/xml',
        body: `<ListBucketResult>
          <IsTruncated>false</IsTruncated>
          <Contents>
            <Key>open_pencil_storage/canvases/remote-1.fig</Key>
            <LastModified>2026-01-02T03:04:05.000Z</LastModified>
            <Size>${fixture.byteLength}</Size>
          </Contents>
        </ListBucketResult>`
      })
      return
    }
    if (url.pathname.endsWith('/remote-1.meta.json')) {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ name: 'Remote design', updatedAt: '2026-01-02T03:04:05.000Z' })
      })
      return
    }
    if (url.pathname.endsWith('/remote-1.fig') && route.request().headers().range) {
      const range = route.request().headers().range
      const explicit = range?.match(/^bytes=(\d+)-(\d+)$/)
      const suffix = range?.match(/^bytes=-(\d+)$/)
      let start: number
      let end: number
      if (explicit) {
        start = Number(explicit[1])
        end = Math.min(Number(explicit[2]), fixture.byteLength - 1)
      } else if (suffix) {
        const length = Math.min(Number(suffix[1]), fixture.byteLength)
        start = fixture.byteLength - length
        end = fixture.byteLength - 1
      } else {
        await route.fulfill({ status: 416 })
        return
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) {
        await route.fulfill({ status: 416 })
        return
      }
      await route.fulfill({
        status: 206,
        headers: {
          'Content-Range': `bytes ${start}-${end}/${fixture.byteLength}`
        },
        contentType: 'application/octet-stream',
        body: fixture.subarray(start, end + 1)
      })
      rangeGets++
      return
    }
    if (url.pathname.endsWith('/remote-1.fig') && route.request().method() === 'HEAD') {
      await route.fulfill({
        status: 200,
        headers: { 'Content-Length': String(fixture.byteLength) }
      })
      return
    }
    if (url.pathname.endsWith('/remote-1.fig')) {
      fullDocumentGets++
      await route.fulfill({ contentType: 'application/octet-stream', body: fixture })
      return
    }
    await route.fulfill({ status: 404 })
  })

  await page.goto('/storage?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.keyboard.press('ControlOrMeta+KeyT')
  await page.getByRole('button', { name: 'Settings' }).last().click()
  await page.getByTestId('settings-section-storage').click()
  const panel = page.getByTestId('settings-storage-panel')
  await panel.getByRole('button', { name: /S3 storage/ }).click()
  await panel.getByLabel('Endpoint').fill('https://s3.example.com')
  await panel.getByLabel('Bucket').fill('designs')
  await panel.getByLabel('Access key ID').fill('access-key')
  await panel.getByLabel('Secret access key').fill('secret-key')
  await page.getByRole('button', { name: 'Save', exact: true }).click()

  await page.getByTestId('settings-storage-open-workspace').click()
  await expect(page.getByTestId('recent-files-home')).toBeVisible()
  const entry = page.getByRole('button', { name: /^Remote design/ })
  await expect(entry).toBeVisible()
  const preview = entry.locator('img')
  await expect(preview).toBeVisible()
  await expect(preview).toHaveAttribute('src', /^blob:/)
  expect(rangeGets).toBe(3)
  expect(fullDocumentGets).toBe(0)

  await entry.click()
  await expect(page).toHaveURL(/\/$/)
  await canvas.waitForInit()
  await expect(page.getByText('Remote design').first()).toBeVisible()
  expect(fullDocumentGets).toBe(1)
})

const CANCELLED_ID = 'cancelled-open'

/** Stores the document `CANCELLED_ID` in an in-memory bucket. Its full read waits for `release`. */
async function heldStoredDocument(page: Page) {
  const fixture = readFileSync(repoPath('tests/fixtures/gold-preview.fig'))
  const objects = await memoryBucket(page)
  objects.set(`open_pencil_storage/canvases/${CANCELLED_ID}.fig`, fixture)
  objects.set(
    `open_pencil_storage/canvases/${CANCELLED_ID}.meta.json`,
    Buffer.from(JSON.stringify({ name: 'Cancelled design', updatedAt: '2026-01-02T03:04:05.000Z' }))
  )

  const started = createDeferred<undefined>()
  const gate = createDeferred<undefined>()
  const settled = createDeferred<undefined>()
  await page.route('https://s3.example.com/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (
      request.method() !== 'GET' ||
      !url.pathname.endsWith(`/${CANCELLED_ID}.fig`) ||
      request.headers().range
    ) {
      await route.fallback()
      return
    }
    started.resolve(undefined)
    await gate.promise
    try {
      await route.fulfill({ status: 200, body: fixture })
    } finally {
      settled.resolve(undefined)
    }
  })
  return {
    started: started.promise,
    release: () => gate.resolve(undefined),
    settled: settled.promise
  }
}

/** Sets up the in-memory bucket in Settings and shows its workspace on a new Home tab. */
async function connectBucket(page: Page) {
  await page.goto('/storage?test')
  await new CanvasHelper(page).waitForInit()
  await page.keyboard.press('ControlOrMeta+KeyN')
  await page.getByRole('button', { name: 'Settings' }).last().click()
  await page.getByTestId('settings-section-storage').click()
  const panel = page.getByTestId('settings-storage-panel')
  await panel.getByRole('button', { name: /S3 storage/ }).click()
  await panel.getByLabel('Endpoint').fill('https://s3.example.com')
  await panel.getByLabel('Bucket').fill('designs')
  await panel.getByLabel('Access key ID').fill('access-key')
  await panel.getByLabel('Secret access key').fill('secret-key')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByTestId('settings-storage-open-workspace').click()
  await page.getByTestId('tabbar-new').click()
  await expect(page.getByTestId('recent-files-home')).toBeVisible()
}

/**
 * Closes the loading tab once its read has started, and lets the read finish only after the tab
 * is gone, so the open is cancelled rather than completed.
 */
async function closeLoadingTab(page: Page, held: Awaited<ReturnType<typeof heldStoredDocument>>) {
  await held.started
  const tabs = page.getByTestId('tabbar-tab')
  const count = await tabs.count()
  try {
    const closeButton = page.getByTestId('tabbar-close').last()
    await closeButton.hover()
    await closeButton.click()
    await expect(tabs).toHaveCount(count - 1)
  } finally {
    held.release()
  }
  await held.settled
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve())
      })
  )
}

test('closing a loading storage tab does not show an open error on Home', async ({ page }) => {
  const held = await heldStoredDocument(page)
  await connectBucket(page)

  await page.getByRole('button', { name: /^Cancelled design/ }).click()
  await closeLoadingTab(page, held)

  await expect(page.getByTestId('recent-files-home').getByRole('alert')).toHaveCount(0)
})

test.describe('a stored document in Recents', () => {
  // The entry Recents keeps after an earlier open, with no copy on this device, so reopening it
  // reads it from the bucket.
  test.use({
    storageState: async ({ baseURL }, use) => {
      if (!baseURL) throw new Error('Browser test baseURL is required')
      await use({
        cookies: [],
        origins: [
          {
            origin: new URL(baseURL).origin,
            localStorage: [
              {
                name: 'open-pencil:preferences:v1',
                value: JSON.stringify({ version: 1, onboarding: { aiSetup: 'done' } })
              },
              {
                name: 'open-pencil:recent-documents',
                value: JSON.stringify([
                  {
                    id: `storage:s3-compatible:${CANCELLED_ID}`,
                    kind: 'storage',
                    providerId: 's3-compatible',
                    documentId: CANCELLED_ID,
                    name: 'Cancelled design',
                    updatedAt: '2026-01-02T03:04:05.000Z'
                  }
                ])
              }
            ]
          }
        ]
      })
    }
  })

  test('stays in Recents when its loading tab is closed', async ({ page }) => {
    const held = await heldStoredDocument(page)
    await connectBucket(page)
    const home = page.getByTestId('recent-files-home')
    await home.getByRole('navigation').getByRole('button', { name: 'Recent', exact: true }).click()
    const entry = home.getByRole('button', { name: /^Design, Cancelled design/ })
    await expect(entry).toHaveCount(1)

    await entry.click()
    await closeLoadingTab(page, held)

    await expect(home.getByRole('alert')).toHaveCount(0)
    await expect(entry).toHaveCount(1)
  })

  test('can retry a recent document after a temporary storage failure', async ({ page }) => {
    const held = await heldStoredDocument(page)
    let available = false
    await page.route(
      (url) => url.host === 's3.example.com' && url.pathname.endsWith(`/${CANCELLED_ID}.fig`),
      async (route) => {
        if (available || route.request().method() !== 'GET' || route.request().headers().range) {
          await route.fallback()
          return
        }
        await route.fulfill({
          status: 503,
          contentType: 'application/xml',
          body: '<Error><Code>ServiceUnavailable</Code><Message>Temporary storage interruption</Message></Error>'
        })
      }
    )
    await connectBucket(page)
    const home = page.getByTestId('recent-files-home')
    await home.getByRole('navigation').getByRole('button', { name: 'Recent', exact: true }).click()
    const entry = home.getByRole('button', { name: /^Design, Cancelled design/ })

    await entry.click()
    await expect(home.getByRole('alert')).toHaveText('Temporary storage interruption')
    await expect(entry).toBeVisible()

    available = true
    held.release()
    await entry.click()
    await held.settled
    await new CanvasHelper(page).waitForInit()
    await expect(page.getByTestId('canvas-loading')).toBeHidden()
    await expect(page.getByRole('tab', { name: 'Cancelled design', exact: true })).toHaveAttribute(
      'aria-selected',
      'true'
    )
  })

  test('stays in Recents when the network drops while it opens', async ({ page }) => {
    const objects = await memoryBucket(page)
    objects.set(
      `open_pencil_storage/canvases/${CANCELLED_ID}.fig`,
      readFileSync(repoPath('tests/fixtures/gold-preview.fig'))
    )
    await page.route(
      (url) => url.host === 's3.example.com' && url.pathname.endsWith(`/${CANCELLED_ID}.fig`),
      (route) => route.abort('internetdisconnected')
    )
    await connectBucket(page)
    const home = page.getByTestId('recent-files-home')
    await home.getByRole('navigation').getByRole('button', { name: 'Recent', exact: true }).click()
    const entry = home.getByRole('button', { name: /^Design, Cancelled design/ })

    await entry.click()
    await expect(home.getByRole('alert')).toBeVisible()
    await expect(entry).toHaveCount(1)
  })

  test('removes a recent entry when storage says its document is missing', async ({ page }) => {
    await memoryBucket(page)
    await connectBucket(page)
    const home = page.getByTestId('recent-files-home')
    await home.getByRole('navigation').getByRole('button', { name: 'Recent', exact: true }).click()
    const entry = home.getByRole('button', { name: /^Design, Cancelled design/ })

    await entry.click()
    await expect(home.getByRole('alert')).toContainText('Document not found')
    await expect(entry).toHaveCount(0)
  })
})

test('storage workspace directs unconfigured users to Settings', async ({ page }) => {
  await page.goto('/storage?test')
  await new CanvasHelper(page).waitForInit()
  await page.keyboard.press('ControlOrMeta+KeyT')

  await expect(page.getByTestId('recent-files-home')).toBeVisible()
  await expect(page.getByText('Configure storage before using this workspace.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Design', exact: true })).toBeEnabled()

  await page.getByRole('button', { name: 'Settings' }).last().click()
  await page.getByTestId('settings-section-storage').click()
  await expect(page.getByTestId('settings-storage-panel')).toBeVisible()
})

test('Save to storage uploads the open document and lists it in the workspace', async ({
  page
}) => {
  const objects = await memoryBucket(page)

  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()

  // With nowhere to save yet, the command opens the settings where a place is set up.
  let file = await openAppMenu(page, 'File')
  await file.getByRole('menuitem', { name: 'Save to…' }).click()
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Storage' }).click()
  const panel = page.getByTestId('settings-storage-panel')
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: /S3 storage/ }).click()
  await panel.getByLabel('Endpoint').fill('https://s3.example.com')
  await panel.getByLabel('Bucket').fill('designs')
  await panel.getByLabel('Access key ID').fill('access-key')
  await panel.getByLabel('Secret access key').fill('secret-key')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByTestId('app-settings-done').click()

  file = await openAppMenu(page, 'File')
  await file.getByRole('menuitem', { name: 'Save to…' }).click()
  await expect
    .poll(() => [...objects.keys()].filter((key) => key.includes('/canvases/')).sort())
    .toEqual([
      expect.stringMatching(/^open_pencil_storage\/canvases\/[^/]+\.fig$/),
      expect.stringMatching(/^open_pencil_storage\/canvases\/[^/]+\.meta\.json$/)
    ])
  const uploaded = [...objects].find(([key]) => key.endsWith('.fig'))?.[1]
  // An exported .fig is a zip archive holding the document and its thumbnail.
  expect(uploaded?.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]))

  // A new tab opens Home, which lists the bucket's documents once the bucket is chosen.
  file = await openAppMenu(page, 'File')
  await file.getByRole('menuitem', { name: /^New tab/ }).click()
  await expect(page.getByTestId('recent-files-home')).toBeVisible()
  await page.getByRole('button', { name: /^designs/ }).click()
  await expect(page.getByRole('button', { name: /^Untitled/ }).first()).toBeVisible()
})

test('Delete removes a stored document from the bucket, and a document deleted elsewhere drops out', async ({
  page
}) => {
  const objects = await memoryBucket(page)
  for (const [id, name] of [
    ['poster', 'Poster'],
    ['flyer', 'Flyer']
  ]) {
    objects.set(
      `open_pencil_storage/canvases/${id}.fig`,
      readFileSync(repoPath('tests/fixtures/gold-preview.fig'))
    )
    objects.set(
      `open_pencil_storage/canvases/${id}.meta.json`,
      Buffer.from(JSON.stringify({ name, updatedAt: '2026-01-02T03:04:05.000Z' }))
    )
  }

  await page.goto('/?recent-files')
  await expect(page.getByTestId('recent-files-home')).toBeVisible()
  await page.getByRole('button', { name: 'Settings' }).last().click()
  await page.getByTestId('settings-section-storage').click()
  const panel = page.getByTestId('settings-storage-panel')
  await panel.getByRole('button', { name: /S3 storage/ }).click()
  await panel.getByLabel('Endpoint').fill('https://s3.example.com')
  await panel.getByLabel('Bucket').fill('designs')
  await panel.getByLabel('Access key ID').fill('access-key')
  await panel.getByLabel('Secret access key').fill('secret-key')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByTestId('settings-storage-open-workspace').click()

  const poster = page.getByRole('button', { name: /^Poster/ })
  await expect(poster).toBeVisible()
  await poster.hover()
  await page.getByRole('button', { name: 'Actions for Poster' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Delete “Poster”?' })
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(poster).toBeHidden()
  await expect.poll(() => [...objects.keys()].filter((key) => key.includes('/poster.'))).toEqual([])

  objects.delete('open_pencil_storage/canvases/flyer.fig')
  objects.delete('open_pencil_storage/canvases/flyer.meta.json')
  await page.goto('/?recent-files')
  await page.getByRole('button', { name: /^designs/ }).click()
  await expect(page.getByText('No stored documents yet.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Poster|^Flyer/ })).toHaveCount(0)
})
