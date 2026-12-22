import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { findOnPage, textSearchPattern, type TextSearchOptions } from '#core/editor/find'

const ANY_CASE = { matchCase: false, wholeWord: false }
const WHOLE_WORD = { matchCase: false, wholeWord: true }

function ranges(text: string, query: string, options: TextSearchOptions) {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  graph.createNode('TEXT', page.id, { text })
  const pattern = expectDefined(textSearchPattern(query, options), 'pattern')
  return findOnPage(graph, page.id, pattern, { names: false }).map(({ start, end }) => [start, end])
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
  expect(findOnPage(graph, page.id, pattern, { names: false }).map(({ nodeId }) => nodeId)).toEqual(
    [title.id, locked.id]
  )
})

test('names are found beside text, one match a layer, each in its group', () => {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  page.name = 'pencil page'
  const image = {
    type: 'IMAGE',
    color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true
  } as const
  const card = graph.createNode('FRAME', page.id, { name: 'pencil and pencil' })
  const own = graph.createNode('TEXT', card.id, { name: 'pencil', text: 'pencil' })
  const named = graph.createNode('TEXT', card.id, { name: 'pencil label', text: 'Buy' })
  const photo = graph.createNode('FRAME', card.id, { name: 'pencil photo', fills: [image] })
  const section = graph.createNode('SECTION', page.id, { name: 'pencil section' })
  graph.createNode('LINE', card.id, { name: 'pencil line', visible: false })

  const pattern = expectDefined(textSearchPattern('pencil', ANY_CASE), 'pattern')
  const found = findOnPage(graph, page.id, pattern, { names: true })
  expect(found.map(({ nodeId, field, kind }) => [nodeId, field, kind])).toEqual([
    [card.id, 'name', 'frame'],
    [own.id, 'text', 'text'],
    [named.id, 'name', 'text'],
    [photo.id, 'name', 'image'],
    [section.id, 'name', 'other']
  ])
})
