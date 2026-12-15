import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { findTextOnPage, textSearchPattern, type TextSearchOptions } from '#core/editor/find'

const ANY_CASE = { matchCase: false, wholeWord: false }
const WHOLE_WORD = { matchCase: false, wholeWord: true }

function ranges(text: string, query: string, options: TextSearchOptions) {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  graph.createNode('TEXT', page.id, { text })
  const pattern = expectDefined(textSearchPattern(query, options), 'pattern')
  return findTextOnPage(graph, page.id, pattern).map(({ start, end }) => [start, end])
}

describe('searching text', () => {
  test('finds every occurrence, ignoring case unless asked', () => {
    expect(ranges('Pencil pencil PENCIL', 'pencil', ANY_CASE)).toEqual([
      [0, 6],
      [7, 13],
      [14, 20]
    ])
    expect(ranges('Pencil pencil', 'pencil', { matchCase: true, wholeWord: false })).toEqual([
      [7, 13]
    ])
  })

  test('the query is literal text, never a pattern', () => {
    expect(ranges('a.c abc a+c', 'a.c', ANY_CASE)).toEqual([[0, 3]])
    expect(ranges('price $5', '$5', ANY_CASE)).toEqual([[6, 8]])
  })

  test('whole word skips matches inside longer words, accented letters included', () => {
    expect(ranges('cat cats concat café cat.', 'cat', WHOLE_WORD)).toEqual([
      [0, 3],
      [21, 24]
    ])
    expect(ranges('été', 'te', WHOLE_WORD)).toEqual([])
    expect(ranges('café', 'cafe', WHOLE_WORD)).toEqual([])
    expect(ranges('a (b) c', '(b)', WHOLE_WORD)).toEqual([[2, 5]])
  })

  test('an empty query searches for nothing', () => {
    expect(textSearchPattern('', ANY_CASE)).toBeNull()
  })
})

test('a page lists its visible text in document order, locked layers included', () => {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const other = graph.addPage('Other')
  const frame = graph.createNode('FRAME', page.id)
  const title = graph.createNode('TEXT', frame.id, { text: 'Pencil' })
  const locked = graph.createNode('TEXT', frame.id, { text: 'a pencil', locked: true })
  graph.createNode('TEXT', frame.id, { text: 'pencil', visible: false })
  const hidden = graph.createNode('FRAME', page.id, { visible: false })
  graph.createNode('TEXT', hidden.id, { text: 'pencil' })
  graph.createNode('TEXT', other.id, { text: 'pencil' })

  const pattern = expectDefined(textSearchPattern('pencil', ANY_CASE), 'pattern')
  expect(findTextOnPage(graph, page.id, pattern).map(({ nodeId }) => nodeId)).toEqual([
    title.id,
    locked.id
  ])
})
