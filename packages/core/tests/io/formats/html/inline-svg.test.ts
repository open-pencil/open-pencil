import { beforeAll, describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { FIXTURES } from '@open-pencil/test-support/paths'

import { readHTMLDocument } from '#core/io/formats/html/import'
import { fontManager } from '#core/text/font/manager'

/** A family the tests give the font manager a font for, so which text finds a font does not depend on the machine. */
const TEST_FAMILY = 'OpenPencil Test Sans'

beforeAll(async () => {
  const font = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
  await fontManager.markLoaded(TEST_FAMILY, 'Regular', font)
})

describe('inline SVG in HTML import', () => {
  test('draws inline SVG text at the weight CSS gives it, not as an SVG file imports it', async () => {
    const { graph } = await readHTMLDocument(
      `<div style="font-family:'${TEST_FAMILY}'"><svg width="100" height="50"><text x="0" y="40" font-weight="500">Hi</text></svg></div>`
    )
    const text = [...graph.getAllNodes()].find((node) => node.type === 'TEXT')
    expect(text?.fontWeight).toBe(500)
  })

  test("draws inline SVG shapes at the opacity and display the page's CSS gives them", async () => {
    const { graph } = await readHTMLDocument(
      `<style>.faded { opacity: .5 } .gone { display: none }</style>` +
        `<svg width="30" height="10"><rect id="faded" class="faded" width="10" height="10"/>` +
        `<rect id="gone" class="gone" x="20" width="10" height="10"/></svg>`
    )
    const shapes = [...graph.getAllNodes()].filter((node) => node.type === 'VECTOR')
    expect(shapes.find((node) => node.name === 'faded')?.opacity).toBe(0.5)
    expect(shapes.find((node) => node.name === 'gone')?.visible).toBe(false)
  })

  test('applies an inline SVG’s own stylesheet as the page matches it', async () => {
    // The SVG is not its parent's first child, so the second rule does not match.
    const { graph } = await readHTMLDocument(
      `<p>Before</p><svg width="10" height="10">` +
        `<style>.st0 { fill: #FF0000 } svg:first-child rect { stroke: #00FF00 }</style>` +
        `<rect id="shape" class="st0" fill="#0000FF" width="10" height="10"/></svg>`
    )
    const shape = [...graph.getAllNodes()].find((node) => node.name === 'shape')
    expect(shape?.fills[0]?.color).toMatchObject({ r: 1, g: 0, b: 0 })
    expect(shape?.strokes).toEqual([])
  })

  test('masks inline SVG, a named icon too, with the mask it names in the page', async () => {
    const { graph } = await readHTMLDocument(
      `<svg width="0" height="0"><mask id="half"><rect width="12" height="24" fill="white"/></mask></svg>` +
        `<svg data-icon="lucide:square" width="24" height="24" viewBox="0 0 24 24">` +
        `<rect id="shape" width="24" height="24" mask="url(#half)"/></svg>`,
      { baseURL: 'https://example.test/page.html' }
    )
    const shape = [...graph.getAllNodes()].find((node) => node.name === 'shape')
    const wrapper = graph.getNode(shape?.parentId ?? '')
    const [mask] = graph.getChildren(wrapper?.id ?? '')
    expect(wrapper).toMatchObject({ name: 'Mask group', width: 12, height: 24 })
    expect(mask).toMatchObject({ isMask: true, maskType: 'LUMINANCE' })
  })
})
