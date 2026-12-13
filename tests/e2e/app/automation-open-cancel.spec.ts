import { readFile } from 'node:fs/promises'

import { repoPath } from '@open-pencil/test-support/paths'

import { allowAppBoot, expect, test } from '#tests/e2e/fixtures'
import {
  holdFileBytes,
  holdImportedPageFrame,
  openAutomationBridge
} from '#tests/helpers/automation/open-bridge'
import { CanvasHelper } from '#tests/helpers/canvas'
import { currentPageId } from '#tests/helpers/pages'

const FILE_PATH = '/plan.pen'
const ROUTE = '**/files//plan.pen'

test('an automation open can cancel its download and retry the same file', async ({ page }) => {
  allowAppBoot()
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await canvas.drawRect(100, 100, 40, 40)

  const tab = page.getByRole('tab', { name: /Untitled/ })
  const plan = page.getByRole('tab', { name: 'plan', exact: true })
  const fetchStarted = Promise.withResolvers<true>()
  const release = Promise.withResolvers<true>()
  const file = await readFile(repoPath('tests/fixtures/pencil_button.pen'))
  await page.route(
    ROUTE,
    async (route) => {
      fetchStarted.resolve(true)
      await release.promise
      // A cancelled browser request may no longer accept a response.
      await route.fulfill({ body: file }).catch(() => undefined)
    },
    { times: 1 }
  )

  const bridge = await openAutomationBridge(page)
  try {
    bridge.open('download', FILE_PATH)
    await fetchStarted.promise
    bridge.cancel('download')
    expect(await bridge.reply('download')).toMatchObject({ ok: false })
    await expect(plan).toHaveCount(0)
    await expect(tab).toHaveAttribute('aria-selected', 'true')

    release.resolve(true)
    await page.route(ROUTE, (route) => route.fulfill({ body: file }), { times: 1 })
    bridge.open('retry', FILE_PATH)
    expect(await bridge.reply('retry')).toMatchObject({ ok: true, result: { opened: true } })
    await expect(plan).toHaveAttribute('aria-selected', 'true')
    await expect(tab).toBeVisible()
  } finally {
    release.resolve(true)
    await bridge.dispose()
  }
})

test('a cancelled automation open leaves a reused empty tab ready for another file', async ({
  page
}) => {
  allowAppBoot()
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const file = await readFile(repoPath('tests/fixtures/pencil_button.pen'))
  await page.route(ROUTE, (route) => route.fulfill({ body: file }))

  const held = await holdFileBytes(page, 'plan.pen')
  const bridge = await openAutomationBridge(page)
  const tabs = page
    .getByRole('tablist')
    .filter({ has: page.getByTestId('tabbar-tab') })
    .getByRole('tab')
  try {
    bridge.open('preparation', FILE_PATH)
    await held.evaluate((control) => control.started)
    await expect(tabs).toHaveCount(1)
    bridge.cancel('preparation')
    expect(await bridge.reply('preparation')).toMatchObject({ ok: false })
    await expect(tabs.first()).toHaveAccessibleName('Untitled')

    await held.evaluate((control) => control.dispose())
    bridge.open('retry', FILE_PATH)
    expect(await bridge.reply('retry')).toMatchObject({ ok: true, result: { opened: true } })
    await expect(tabs).toHaveCount(1)
    await expect(tabs.first()).toHaveAccessibleName('plan')
  } finally {
    await held.evaluate((control) => control.dispose())
    await held.dispose()
    await bridge.dispose()
  }
})

test('cancelling the first automation caller leaves a shared file open running', async ({
  page
}) => {
  allowAppBoot()
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await canvas.drawRect(100, 100, 40, 40)

  const original = page.getByRole('tab', { name: /Untitled/ })
  const plan = page.getByRole('tab', { name: 'plan', exact: true })
  const file = await readFile(repoPath('tests/fixtures/pencil_button.pen'))
  await page.route(ROUTE, (route) => route.fulfill({ body: file }))
  const held = await holdFileBytes(page, 'plan.pen')
  const bridge = await openAutomationBridge(page)
  try {
    bridge.open('first', FILE_PATH)
    await held.evaluate((control) => control.started)
    await expect(plan).toHaveAttribute('aria-selected', 'true')
    await original.click()
    bridge.open('second', FILE_PATH)
    await expect(plan).toHaveAttribute('aria-selected', 'true')

    bridge.cancel('first')
    expect(await bridge.reply('first')).toMatchObject({ ok: false })
    await expect(plan).toHaveAttribute('aria-selected', 'true')
    await held.evaluate((control) => control.dispose())
    expect(await bridge.reply('second')).toMatchObject({ ok: true, result: { opened: true } })
    await expect(plan).toHaveCount(1)
  } finally {
    await held.evaluate((control) => control.dispose())
    await held.dispose()
    await bridge.dispose()
  }
})

for (const { reuse, edited, outcome } of [
  { reuse: false, edited: false, outcome: 'closes an unedited import tab' },
  { reuse: true, edited: false, outcome: 'restores an empty tab it reused' },
  { reuse: false, edited: true, outcome: 'keeps an imported tab with a collection edit' }
]) {
  test(`cancelling HTML during presentation ${outcome}`, async ({ page }) => {
    allowAppBoot()
    await page.goto('/?test')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    if (!reuse) await canvas.drawRect(100, 100, 40, 40)
    const originalPage = await currentPageId(page)

    await page.route('**/files//interrupted.html', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<div style="width:80px;height:40px;background:red">Example</div>'
      })
    )
    const held = await holdImportedPageFrame(page, 'interrupted')
    const bridge = await openAutomationBridge(page)
    try {
      bridge.open('html', '/interrupted.html')
      await held.evaluate((control) => control.waiting)
      const imported = page.getByRole('tab', { name: /^interrupted(?: |$)/ })
      await expect(imported).toBeVisible()
      if (edited) await held.evaluate((control) => control.addCollection('New tokens'))
      bridge.cancel('html')
      expect(await bridge.reply('html')).toMatchObject({ ok: false })
      await held.evaluate((control) => control.release())
      if (edited) {
        await expect(imported).toHaveAttribute('aria-selected', 'true')
        expect(await held.evaluate((control) => control.collectionNames())).toContain('New tokens')
      } else {
        await expect(imported).toHaveCount(0)
        await expect(page.getByRole('tab', { name: /Untitled/ })).toHaveAttribute(
          'aria-selected',
          'true'
        )
        expect(await currentPageId(page)).toBe(originalPage)
      }
    } finally {
      await held.evaluate((control) => control.release())
      await held.dispose()
      await bridge.dispose()
    }
  })
}
