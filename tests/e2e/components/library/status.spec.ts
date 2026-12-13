import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import {
  addComponent,
  enableLibrary,
  libraryLocation,
  newDocument,
  publishLibraryFile
} from '#tests/helpers/libraries/documents'
import { forgetLibraryFiles, pickOriginFile } from '#tests/helpers/libraries/files'

test('says which library a file can’t find, and finds it again where the person picks it', async ({
  page
}) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  await addComponent(page, 'Status button')
  await publishLibraryFile(page, 'status-kit.fig', 'status-kit', 'Status kit')
  await newDocument(page)
  await addComponent(page, 'Other button')
  await publishLibraryFile(page, 'other-kit.fig', 'other-kit', 'Other kit')

  await newDocument(page)
  const { manager, row } = await enableLibrary(page, 'Status kit')
  await expect(row.getByTestId('library-place')).toHaveText('status-kit.fig')
  await page.keyboard.press('Escape')
  const placed = { kind: 'file', path: 'status-kit.fig' }
  expect(await libraryLocation(page, 'status-kit')).toEqual(placed)

  // A browser that lost the files it was given, reading the document's libraries again.
  await forgetLibraryFiles(page)
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  await expect(manager).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(manager).toBeHidden()
  const banner = page.getByTestId('library-status-banner')
  const issue = banner.getByTestId('library-status-issue')
  await expect(issue).toHaveCount(1)
  await expect(issue).toHaveAttribute('data-problem', 'missing')
  await expect(banner.getByTestId('library-status-locate')).toBeVisible()
  // The copies the file holds still draw meanwhile.
  canvas.assertNoErrors()

  // Another library's file is refused, and the document still names its own.
  await pickOriginFile(page, 'other-kit.fig', () =>
    banner.getByTestId('library-status-locate').click()
  )
  // The refusal is reported as an error.
  await expect(
    page.getByRole('region', { name: 'Notifications (F8)' }).locator('[data-tone="error"]')
  ).toHaveCount(1)
  await expect(issue).toHaveAttribute('data-problem', 'missing')
  expect(await libraryLocation(page, 'status-kit')).toEqual(placed)

  await pickOriginFile(page, 'status-kit.fig', () =>
    banner.getByTestId('library-status-locate').click()
  )
  await expect(banner).toBeHidden()
  expect(await libraryLocation(page, 'status-kit')).toEqual(placed)
})
