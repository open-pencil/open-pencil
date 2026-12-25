import { describe, expect, test } from 'bun:test'

import { createAPI } from '#core-tests/helpers/figma-api'

import { compileScript } from '#core/tools/analyze/eval/wrap'

describe('writes to members a node does not have', () => {
  test.each([
    ['a misspelled one', 'figma.createFrame().filles = []'],
    ['one Figma has on other nodes', 'figma.createRectangle().gridRowCount = 2'],
    ['a read-only one', "figma.createFrame().id = 'x'"],
    ['one of a style', 'figma.createPaintStyle().paint = []']
  ])('throw in a script: %s', async (_name, code) => {
    await expect(compileScript(code)(createAPI())).rejects.toBeInstanceOf(TypeError)
  })
})
