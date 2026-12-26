import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { figThumbnailSize } from '#cli-tests/helpers/fig'
import { runCLI } from '#cli-tests/helpers/run'
import * as v from 'valibot'

import { measureDocumentText } from '@open-pencil/core/io/formats/raster'
import { getTextMeasurer } from '@open-pencil/core/layout'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { loadDocument } from '#cli/headless'

setDefaultTimeout(60_000)

const cli = (args: string[], stdin?: string) => runCLI(args, { stdin })

describe('eval CLI', () => {
  test('measures the text a script edits in the font the document sets for it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'open-pencil-eval-fonts-'))
    const source = join(dir, 'tag.pen')
    const output = join(dir, 'tag.fig')
    // Inter at 600 is not among the faces the measurer starts with.
    await Bun.write(
      source,
      JSON.stringify({
        version: '2.21',
        children: [
          {
            id: 'tag',
            type: 'frame',
            layout: 'horizontal',
            padding: [4, 10],
            children: [
              {
                id: 'label',
                type: 'text',
                content: '1 lote',
                fontFamily: 'Inter',
                fontSize: 12,
                fontWeight: '600',
                fill: '#111111'
              }
            ]
          }
        ]
      })
    )
    const script = `figma.root.findOne((node) => node.type === 'TEXT').characters = '1 lote propuesto'`
    expect((await cli(['eval', source, '--stdin', '-o', output], script)).exitCode).toBe(0)

    const graph = await loadDocument(output)
    const label = [...graph.getAllNodes()].find((node) => node.type === 'TEXT')
    if (!label) throw new Error('Expected the label')
    await measureDocumentText(graph)
    const measured = getTextMeasurer()?.(label)
    if (!measured) throw new Error('Expected the label measured in its font')
    expect(label.width).toBeCloseTo(measured.width, 0)
    expect(label.height).toBeCloseTo(measured.height, 0)
  })

  test('measures the text a script writes, its line breaks and wrapping included', async () => {
    const script = `
      await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
      const line = figma.createText()
      line.characters = 'one'
      const lines = figma.createText()
      lines.characters = 'one\\ntwo\\nthree'
      const paragraph = figma.createText()
      paragraph.characters = 'A paragraph that wraps over several lines'
      paragraph.resize(80, 20)
      paragraph.textAutoResize = 'HEIGHT'
      return { line: line.height, lines: lines.height, paragraph: paragraph.height }
    `
    const result = await cli(
      ['eval', join(FIXTURES, 'circle-text.fig'), '--stdin', '--json'],
      script
    )
    expect(result.exitCode).toBe(0)
    const heights = v.parse(
      v.pipe(
        v.string(),
        v.parseJson(),
        v.object({ line: v.number(), lines: v.number(), paragraph: v.number() })
      ),
      result.stdout
    )
    expect(heights.lines).toBeGreaterThan(heights.line * 2)
    expect(heights.paragraph).toBeGreaterThan(heights.line * 2)
  })

  test('measures geometry, booleans, and flatten with the renderer that measures text', async () => {
    const script = `
      const rect = figma.createRectangle()
      rect.resize(40, 20)
      rect.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 1 } }]
      rect.strokeWeight = 4
      const fill = rect.fillGeometry[0].data
      const strokes = rect.strokeGeometry.length
      const outline = rect.outlineStroke().name
      const flat = figma.flatten([figma.createStar()], figma.currentPage)
      return { fill, strokes, outline, flattened: flat.vectorNetwork.vertices.length > 0 }
    `
    const result = await cli(
      ['eval', join(FIXTURES, 'circle-text.fig'), '--stdin', '--json'],
      script
    )
    expect(result.exitCode).toBe(0)
    const measured = v.parse(
      v.pipe(
        v.string(),
        v.parseJson(),
        v.object({
          fill: v.string(),
          strokes: v.number(),
          outline: v.string(),
          flattened: v.boolean()
        })
      ),
      result.stdout
    )
    expect(measured).toEqual({
      fill: 'M0 0 L40 0 L40 20 L0 20 L0 0 Z',
      strokes: 1,
      outline: 'Rectangle (Stroke)',
      flattened: true
    })
  })

  test('saves a script’s edits laid out, though the script never read them back', async () => {
    const out = join(await mkdtemp(join(tmpdir(), 'open-pencil-eval-')), 'badge.fig')
    // A hugging badge whose label a property shortens: its saved width fits the new label.
    const script = `
      const badge = figma.createComponent()
      badge.name = 'Badge'
      badge.layoutMode = 'HORIZONTAL'
      badge.paddingLeft = badge.paddingRight = 10
      badge.primaryAxisSizingMode = 'AUTO'
      badge.counterAxisSizingMode = 'AUTO'
      const label = figma.createText()
      label.characters = 'Placeholder'
      badge.appendChild(label)
      const prop = badge.addComponentProperty('Label', 'TEXT', 'Placeholder')
      label.componentPropertyReferences = { characters: prop }
      const instance = badge.createInstance()
      instance.name = 'Short'
      instance.setProperties({ [prop]: '2' })
    `
    const written = await cli(
      ['eval', join(FIXTURES, 'gold-preview.fig'), '--stdin', '-o', out, '-q'],
      script
    )
    expect(written.exitCode).toBe(0)
    const read = await cli([
      'eval',
      out,
      '--json',
      '--code',
      `
        const short = figma.currentPage.findOne((n) => n.name === 'Short')
        const badge = figma.currentPage.findOne((n) => n.type === 'COMPONENT' && n.name === 'Badge')
        return [short.width < badge.width, short.children[0].width < badge.children[0].width]
      `
    ])
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), v.array(v.boolean())), read.stdout)
    expect(parsed.success && parsed.output).toEqual([true, true])
  })

  test('--write saves a thumbnail of the Cover page', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'open-pencil-eval-'))
    const html = join(dir, 'tall.html')
    const file = join(dir, 'cover.fig')
    await writeFile(html, '<div style="width:100px;height:400px;background:#000"></div>')
    expect((await cli(['import', html, '-o', file])).exitCode).toBe(0)

    const script = `
      const cover = figma.createPage()
      cover.name = 'Cover'
      const card = figma.createRectangle()
      card.resize(300, 200)
      cover.appendChild(card)
    `
    expect((await cli(['eval', file, '--stdin', '-w', '-q'], script)).exitCode).toBe(0)

    const { width, height } = figThumbnailSize(await readFile(file))
    // Not the 1 × 1 placeholder, and the Cover page's 3:2 card rather than the first page's.
    expect(Math.min(width, height)).toBeGreaterThan(1)
    expect(width / height).toBeCloseTo(300 / 200, 2)
  })

  test('saving a script’s edits leaves the layers it did not touch where they were', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'open-pencil-eval-untouched-'))
    const geometry = `
      const layers = figma.currentPage.findAll(() => true)
      return layers.map((n) => [n.id, n.x, n.y, n.width, n.height].map((v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v))
    `
    const Geometry = v.array(v.array(v.union([v.string(), v.number()])))
    const read = async (file: string) => {
      const result = await cli(['eval', file, '--json', '--code', geometry])
      const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), Geometry), result.stdout)
      if (!parsed.success) throw new Error(result.stderr)
      return new Map(parsed.output.map(([id, ...rest]) => [String(id), rest.join(',')]))
    }
    const before = await read(join(FIXTURES, 'gold-preview.fig'))
    const edits = {
      tagged: `figma.root.setPluginData('note', 'kept')`,
      // A frame holding the instance whose text is overridden.
      faded: `figma.currentPage.findOne((n) => n.type === 'TEXT' && n.characters === 'Category').parent.parent.opacity = 0.5`
    }
    for (const [name, script] of Object.entries(edits)) {
      const out = join(dir, `${name}.fig`)
      const written = await cli(
        ['eval', join(FIXTURES, 'gold-preview.fig'), '--stdin', '-o', out, '-q'],
        script
      )
      expect(written.exitCode).toBe(0)
      const after = await read(out)
      const moved = [...before].filter(([id, box]) => after.get(id) !== box).map(([id]) => id)
      expect({ name, moved }).toEqual({ name, moved: [] })
    }
  })
})
