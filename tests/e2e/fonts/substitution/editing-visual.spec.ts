import type * as ResolverModule from '#core/text/resolver/index'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { canvasAtOrigin } from '#tests/helpers/canvas/page-scene'
import { pageModule } from '#tests/helpers/runner/browser/handle'

/** The corner of the canvas around the text, so the glyphs are much of the shot. */
const TEXT_REGION = { width: 680, height: 280 }
/** Missing glyphs change a few percent of the shot, and the default 1% would let half go. */
const GLYPHS_TOLERANCE = { maxDiffPixelRatio: 0.002 }

/**
 * The canvas once the missing-face notice has shown or gone. With a substitute face loaded, the
 * text draws in it rather than from the baked picture, before an edit and after one, and edited
 * text brings the notice.
 */
async function expectCanvas(canvas: CanvasHelper, name: string, substituted: boolean) {
  await canvas.waitForRender()
  canvas.assertNoErrors()
  expect(await canvasAtOrigin(canvas, substituted, TEXT_REGION)).toMatchSnapshot(
    `${name}.png`,
    GLYPHS_TOLERANCE
  )
}

test('first edit replaces baked missing-font glyphs with visible live substitution', async ({
  page
}) => {
  await page.goto('/?test&no-chrome&no-rulers')
  const editor = { page, canvas: new CanvasHelper(page) }
  await editor.canvas.waitForInit()
  await editor.canvas.clearCanvas()
  const resolverModule = await pageModule<typeof ResolverModule>(
    page,
    '/packages/core/src/text/resolver/index.ts'
  )
  const textId = await resolverModule.evaluate(async ({ fontFaceDemand, fontResolver }) => {
    const store = window.openPencil?.getStore?.()
    if (!store?.renderer) throw new Error('OpenPencil renderer not initialized')
    const pageId = store.state.currentPageId
    const node = store.graph.createNode('TEXT', pageId, {
      name: 'Missing font text',
      x: 120,
      y: 150,
      width: 520,
      height: 90,
      text: 'Missing font stays visible',
      fontFamily: 'Inter',
      fontSize: 40,
      fontWeight: 400,
      textAutoResize: 'NONE',
      fills: [
        { type: 'SOLID', color: { r: 0.06, g: 0.08, b: 0.14, a: 1 }, visible: true, opacity: 1 }
      ]
    })
    await store.loadFontsForNodes([node.id])
    const baked = store.renderer.buildTextPicture(node)
    if (!baked) throw new Error('Could not build baked text fixture')
    node.fontFamily = 'Unavailable Visual Test Face'
    // The face gives up after the baked picture is in place, as a font that never arrives does.
    queueMicrotask(() => {
      fontResolver.exhaust(fontFaceDemand(node.fontFamily, 'Regular', node.text))
      store.requestRender()
    })
    node.textPicture = baked
    store.select([node.id])
    store.requestRender()
    return node.id
  })

  await editor.page.waitForFunction((id) => {
    const store = window.openPencil?.getStore?.()
    const node = store?.graph.getNode(id)
    return node ? store?.renderer?.nodeFontReadiness(node) === 'substituted' : false
  }, textId)
  await expectCanvas(editor.canvas, 'missing-font-baked-before-edit', false)

  await editor.page.keyboard.press('Enter')
  const textarea = editor.page.locator('textarea[aria-hidden="true"]')
  await textarea.fill('!')
  await textarea.dispatchEvent('input')
  await expectCanvas(editor.canvas, 'missing-font-live-substitution-after-first-edit', true)

  const edited = await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    const node = store?.graph.getNode(id)
    return node?.type === 'TEXT'
      ? {
          text: node.text,
          textPicture: node.textPicture,
          derivedTextGlyphs: node.derivedTextGlyphs,
          readiness: store?.renderer?.nodeFontReadiness(node)
        }
      : null
  }, textId)
  expect(edited).toEqual({
    text: '!',
    textPicture: null,
    derivedTextGlyphs: null,
    readiness: 'substituted'
  })

  await editor.page.keyboard.press('Escape')
  await editor.canvas.undo()
  await expectCanvas(editor.canvas, 'missing-font-substitution-after-undo', true)
})
