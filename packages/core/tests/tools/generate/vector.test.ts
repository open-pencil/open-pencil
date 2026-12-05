import { afterEach, describe, expect, test } from 'bun:test'

import { getTool, setupToolTest } from '#core-tests/helpers/tools'

import { GenerationRefusedError, setVectorGenerator } from '@open-pencil/core/tools'

/** A drawing as Quiver answers: sized, with its own viewBox. */
function drawing(width: number, height: number) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<path d="M0 0H${width}L0 ${height}Z" fill="#0542BA"/></svg>`
  )
}

function setup() {
  const { figma } = setupToolTest()
  return {
    figma,
    draw: (args: Record<string, unknown>) => getTool('generate_vector').execute(figma, args)
  }
}

afterEach(() => setVectorGenerator(null))

describe('generate_vector tool', () => {
  test('imports the drawing as layers fitted within the size asked for', async () => {
    const { figma, draw } = setup()
    const parent = figma.createFrame()
    const asked: unknown[] = []
    setVectorGenerator({
      aspectRatios: ['1:1', '16:9'],
      async generate(request) {
        asked.push(request)
        return drawing(1024, 576)
      }
    })
    const result = await draw({
      prompt: ' a paper crane ',
      parent_id: parent.id,
      x: 10,
      y: 20,
      width: 320,
      height: 200
    })
    expect(asked).toEqual([{ prompt: 'a paper crane', aspectRatio: '16:9' }])
    expect(result).toEqual({
      id: expect.any(String),
      name: 'a paper crane',
      aspectRatio: '16:9',
      width: 320,
      height: 180
    })
    const frame = figma.getNodeById((result as { id: string }).id)
    expect(frame?.parent?.id).toBe(parent.id)
    expect([frame?.x, frame?.y]).toEqual([10, 20])
    expect(frame?.children).toHaveLength(1)
    // Only the drawing's own shapes paint; the frame adds no white square behind them.
    expect(frame && 'fills' in frame ? frame.fills : null).toEqual([])
  })

  test('draws a square of the default size when no size is named', async () => {
    const { draw } = setup()
    setVectorGenerator({ aspectRatios: ['16:9', '1:1'], generate: async () => drawing(1024, 1024) })
    expect(await draw({ prompt: 'a crane', name: 'Crane' })).toMatchObject({
      name: 'Crane',
      aspectRatio: '1:1',
      width: 256,
      height: 256
    })
  })

  test('refuses a parent that does not exist before drawing', async () => {
    const { draw } = setup()
    let drawn = 0
    setVectorGenerator({
      aspectRatios: ['1:1'],
      async generate() {
        drawn += 1
        return drawing(1024, 1024)
      }
    })
    expect(await draw({ prompt: 'a crane', parent_id: '0:404' })).toEqual({
      error: 'Parent 0:404 not found'
    })
    expect(drawn).toBe(0)
  })

  test('refuses a parent that cannot hold layers before drawing', async () => {
    const { figma, draw } = setup()
    let drawn = 0
    setVectorGenerator({
      aspectRatios: ['1:1'],
      async generate() {
        drawn += 1
        return drawing(1024, 1024)
      }
    })
    const rectangle = figma.createRectangle()
    expect(await draw({ prompt: 'a crane', parent_id: rectangle.id })).toEqual({
      error: expect.stringContaining('cannot hold layers')
    })
    expect(drawn).toBe(0)
  })

  test('puts the drawing on the page it was asked for, even if the person moves on', async () => {
    const { figma, draw } = setup()
    const first = figma.currentPage
    const second = figma.createPage()
    setVectorGenerator({
      aspectRatios: ['1:1'],
      async generate() {
        figma.currentPage = second
        return drawing(1024, 1024)
      }
    })
    const result = await draw({ prompt: 'a crane' })
    expect(figma.getNodeById((result as { id: string }).id)?.parent?.id).toBe(first.id)
  })

  test("passes a provider's refusal on, and reports a drawing with nothing to import", async () => {
    const { figma, draw } = setup()
    setVectorGenerator({
      aspectRatios: ['1:1'],
      async generate() {
        throw new GenerationRefusedError('The prompt was refused.')
      }
    })
    expect(await draw({ prompt: 'a crane' })).toEqual({ error: 'The prompt was refused.' })
    setVectorGenerator({ aspectRatios: ['1:1'], generate: async () => 'not svg' })
    expect(await draw({ prompt: 'a crane' })).toEqual({
      error: 'The drawing had nothing OpenPencil can import.'
    })
    expect(figma.currentPage.children).toHaveLength(0)
  })

  test('tells the model what to use instead when nothing draws vectors', async () => {
    const { draw } = setup()
    expect(await draw({ prompt: 'a crane' })).toEqual({
      error: expect.stringContaining('icons')
    })
  })
})
