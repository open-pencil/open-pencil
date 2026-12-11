import { describe, expect, test } from 'bun:test'

import { selectionColors } from '@open-pencil/core'
import { renderNodesToPPTX } from '@open-pencil/core/io'
import { parsePenFile } from '@open-pencil/pen'
import { expectDefined } from '@open-pencil/test-support/assert'

import { slideXML, stubRasterize, unzipPPTX } from '../pptx/export/helpers'

// A `.pen` hex alpha is the paint's opacity. Kept in the color as well, everything that reads
// the color's alpha times the opacity saw it squared: `#00000066` at 16% for 40%.
function parseMark() {
  return parsePenFile(
    JSON.stringify({
      version: '2.21',
      children: [
        {
          id: 'slide',
          type: 'frame',
          layout: 'none',
          width: 200,
          height: 100,
          children: [
            {
              id: 'mark',
              type: 'rectangle',
              x: 10,
              y: 10,
              width: 40,
              height: 40,
              fill: '#00000066',
              stroke: '#00000066',
              strokeWidth: 2
            }
          ]
        }
      ]
    })
  )
}

describe('a .pen hex alpha', () => {
  test('shows once in Selection colors', () => {
    const [color] = selectionColors(parseMark(), ['mark'])
    expect(color?.count).toBe(2)
    expect(color?.opacity).toBeCloseTo(0x66 / 255, 6)
  })

  test('exports once to PPTX', async () => {
    const graph = parseMark()
    const pageId = graph.getPages()[0].id
    const data = expectDefined(
      await renderNodesToPPTX(graph, pageId, ['slide'], { rasterize: stubRasterize })
    )
    const alphas = [...slideXML(unzipPPTX(data), 1).matchAll(/<a:alpha val="(\d+)"/g)]
    expect(alphas.map((match) => match[1])).toEqual(['40000', '40000'])
  })
})
