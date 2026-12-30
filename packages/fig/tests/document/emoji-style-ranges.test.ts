import { expect, test } from 'bun:test'

import { materializeDocument } from '#fig/document/materialize'
import { exportTextData } from '#fig/node-change/text/data-export'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

// Figma lists one style per code point, so a flag, two of them, counts for two and not four.
const TEXT_DATA = {
  characters: '🇵🇱 42',
  characterStyleIDs: [0, 0, 0, 1, 1],
  styleOverrideTable: [{ styleID: 1, fontSize: 24 }]
}

function openText(textData: typeof TEXT_DATA) {
  const { graph } = materializeDocument([
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', parentIndex: { guid: guid(0), position: 'a' } },
    {
      guid: guid(2),
      type: 'TEXT',
      parentIndex: { guid: guid(1), position: 'a' },
      fontSize: 16,
      textData
    }
  ] as NodeChange[])
  return expectDefined(graph.getNode(guidToString(guid(2))), 'text')
}

test('a style after an emoji keeps its characters through a read and a save', () => {
  const text = openText(TEXT_DATA)

  expect(text.styleRuns.map(({ start, length }) => [start, length])).toEqual([[5, 2]])
  expect(exportTextData(text, () => ({ type: 'SOLID' }))?.characterStyleIDs).toEqual(
    TEXT_DATA.characterStyleIDs
  )
})

test('a file saved with a style for each UTF-16 unit keeps its styles after an emoji', () => {
  const text = openText({ ...TEXT_DATA, characterStyleIDs: [0, 0, 0, 0, 0, 1, 1] })

  expect(text.styleRuns.map(({ start, length }) => [start, length])).toEqual([[5, 2]])
})
