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
})
