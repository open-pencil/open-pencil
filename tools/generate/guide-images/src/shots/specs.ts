import type { Page } from '@playwright/test'

import { boxOf, settle } from '../app.ts'
import { PANEL_RADIUS, picture, type Shot } from './shared.ts'

/**
 * A Theme collection with Light and Dark modes, and the Button set a spec documents, its primary
 * variant bound to the theme: a render creates only the collections its layers use.
 */
const COMPONENTS = `
const theme = defineVars('Theme', { Accent: '#2563EB', Surface: '#FFFFFF', Radius: 8 }, { mode: 'Light' })
defineMode(theme, 'Dark', { Accent: '#60A5FA', Surface: '#18181B' })
return <ComponentSet name="Button" flex="col" gap={20} p={20}>
  <Component name="Variant=Primary" flex="row" px={28} py={10} rounded={theme.Radius} bg={theme.Accent} items="center">
    <Text name="Label" size={14} weight={600} color="#FFFFFF" text={property('Label', 'Save')} />
  </Component>
  <Component name="Variant=Secondary" flex="row" px={28} py={10} rounded={theme.Radius} bg="#E4E4E7" items="center">
    <Text name="Label" size={14} weight={600} color="#18181B" text={property('Label', 'Save')} />
  </Component>
</ComponentSet>`

/** The Button's spec: its use, a live instance, do's and don'ts, and the colours it takes. */
const SPEC = `# Buttons

Use a button for the main action on a screen. Primary buttons use :token{name="Accent"}, with corners rounded by :token{name="Radius"}.

::instance{component="Button" Variant="Primary" Label="Save changes"}
::

## Do and don't

- [x] One primary button per screen
- [ ] Two primary buttons side by side

## Theme

::tokens{collection="Theme"}
::
`

/** Builds the Button set and its spec beside it, and returns the spec's ID. */
async function openSpec(page: Page): Promise<string> {
  const id = await page.evaluate(
    async ({ components, markdown }) => {
      const store = window.openPencil?.getStore?.()
      const run = window.openPencil?.test?.automation
      if (!store || !run) throw new Error('OpenPencil store not initialized')
      for (const layer of store.graph.getChildren(store.state.currentPageId)) {
        store.graph.deleteNode(layer.id)
      }
      await run('tool', { name: 'render', args: { jsx: components, x: 0, y: 0 } })
      const result = await run('tool', {
        name: 'create_spec',
        args: { markdown, x: 240, y: 0, width: 560 }
      })
      const spec = (result as { result?: { id?: string } } | undefined)?.result?.id
      if (!spec) throw new Error(`No spec: ${JSON.stringify(result)}`)
      store.select([])
      store.undo.clear()
      return spec
    },
    { components: COMPONENTS, markdown: SPEC }
  )
  await settle(page)
  return id
}

/** Longer than the canvas flashes layers an AI tool drew. */
const EDIT_FLASH_MS = 1000

/** Fits the page's layers in the canvas, once the flash on the layers the tools drew is gone. */
async function fit(page: Page) {
  await page.evaluate(() => window.openPencil?.getStore?.()?.zoomToFit())
  await page.mouse.move(5, 400)
  // The flash fades, but only a new frame shows it gone.
  await page.waitForTimeout(EDIT_FLASH_MS)
  await page.evaluate(() => window.openPencil?.getStore?.()?.requestRender())
  await settle(page)
}

/** Where a spec's block `index` starts on screen. */
function blockPoint(page: Page, spec: string, index: number) {
  return page.evaluate(
    ({ spec, index }) => {
      const store = window.openPencil?.getStore?.()
      const canvas = document.querySelector('[data-test-id="canvas-element"]')
      const block = store?.graph.getChildren(spec)[index]
      if (!store || !canvas || !block) throw new Error('No block')
      const { x, y } = store.graph.getAbsolutePosition(block.id)
      const { left, top } = canvas.getBoundingClientRect()
      const { zoom, panX, panY } = store.state
      return { x: left + (x + 4) * zoom + panX, y: top + (y + block.height / 2) * zoom + panY }
    },
    { spec, index }
  )
}

/** The whole window. */
function windowPicture(page: Page) {
  const size = page.viewportSize()
  if (!size) throw new Error('The window has no size')
  return picture(page, { x: 0, y: 0, ...size }, 0)
}

const WINDOW = { width: 1280, height: 800 }

/** The pictures on this page, by name. */
export const SHOTS: Record<string, Shot> = {
  spec: {
    window: WINDOW,
    async take(page) {
      await openSpec(page)
      await fit(page)
      return windowPicture(page)
    }
  },
  insert: {
    window: WINDOW,
    async take(page) {
      const spec = await openSpec(page)
      await fit(page)
      // The paragraph under the heading: type at its end, then start a block after it.
      const at = await blockPoint(page, spec, 1)
      await page.mouse.click(at.x, at.y)
      await page.mouse.dblclick(at.x, at.y)
      await page.keyboard.press('End')
      await page.keyboard.press('Enter')
      await page.keyboard.type('/')
      const menu = page.getByTestId('spec-insert-menu')
      await menu.waitFor()
      await settle(page)
      const box = await boxOf(menu)
      const clip = { x: box.x + 1, y: box.y + 1, width: box.width - 2, height: box.height - 2 }
      return picture(page, clip, PANEL_RADIUS)
    }
  },
  code: {
    window: WINDOW,
    async take(page) {
      const spec = await openSpec(page)
      await page.evaluate((id) => window.openPencil?.getStore?.()?.select([id]), spec)
      await page.getByTestId('properties-tab-code').click()
      await fit(page)
      return windowPicture(page)
    }
  }
}
