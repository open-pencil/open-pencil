import { afterEach, describe, expect, test } from 'bun:test'

import type { SceneNode, StyleRun } from '@open-pencil/scene-graph'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { createEditor, findOnPage, textSearchPattern } from '#core/editor'

const BOLD = { fontWeight: 700 }

const editors: ReturnType<typeof createEditor>[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function setup() {
  const editor = createEditor()
  editors.push(editor)
  const { graph } = editor
  const pageId = editor.state.currentPageId
  return {
    editor,
    graph,
    pageId,
    add: (text: string, props: Partial<SceneNode> = {}, parentId = pageId) =>
      graph.createNode('TEXT', parentId, { text, ...props }),
    textOf: (id: string) => getNodeOrThrow(graph, id).text,
    find: (query: string) =>
      findOnPage(
        graph,
        pageId,
        expectDefined(textSearchPattern(query, { matchCase: false, wholeWord: false }), 'pattern'),
        { names: true }
      )
  }
}

describe('replacing text', () => {
  test('every match goes in one undo step, locked layers included', () => {
    const { editor, add, find, textOf } = setup()
    const a = add('pencil and pencil')
    const locked = add('pencil', { locked: true })

    expect(editor.replaceTextMatches(find('pencil'), 'pen', { keepCase: true })).toBe(3)
    expect([textOf(a.id), textOf(locked.id)]).toEqual(['pen and pen', 'pen'])

    editor.undo.undo()
    expect([textOf(a.id), textOf(locked.id)]).toEqual(['pencil and pencil', 'pencil'])
    expect(editor.undo.canUndo).toBe(false)
  })

  // Measured in Figma desktop.
  test.each([
    ['pencil', 'GitHub', 'GitHub'],
    ['Pencil', 'red pen', 'Red pen'],
    ['PENCIL', 'GitHub', 'GITHUB'],
    ['pEnCil', 'red pen', 'red pen']
  ])('%s becomes the case of what it replaces: %s → %s', (text, replacement, expected) => {
    const { editor, add, find, textOf } = setup()
    const node = add(text)
    editor.replaceTextMatches(find('pencil'), replacement, { keepCase: true })
    expect(textOf(node.id)).toBe(expected)
  })

  test('the replacement goes in as typed when the case was asked for', () => {
    const { editor, add, find, textOf } = setup()
    const node = add('PENCIL')
    editor.replaceTextMatches(find('pencil'), 'pen', { keepCase: false })
    expect(textOf(node.id)).toBe('pen')
  })

  test('a match across two styles takes its first character’s, and later styles move along', () => {
    const { editor, graph, add, find } = setup()
    const link: StyleRun['style'] = { hyperlink: { type: 'URL', value: 'https://example.com' } }
    const node = add('a pencil b link', {
      styleRuns: [
        { start: 2, length: 3, style: BOLD },
        { start: 11, length: 4, style: link }
      ]
    })
    editor.replaceTextMatches(find('pencil'), 'pens', { keepCase: true })
    const { text, styleRuns } = getNodeOrThrow(graph, node.id)
    expect(text).toBe('a pens b link')
    expect(styleRuns).toEqual([
      { start: 2, length: 4, style: BOLD },
      { start: 9, length: 4, style: link }
    ])
  })

  test('a layer whose text changed since the search is left alone', () => {
    const { editor, graph, add, find, textOf } = setup()
    const node = add('a pencil')
    const matches = find('pencil')
    graph.updateNode(node.id, { text: 'pencil first' })
    expect(editor.replaceTextMatches(matches, 'pen', { keepCase: true })).toBe(0)
    expect(textOf(node.id)).toBe('pencil first')
    expect(editor.undo.canUndo).toBe(false)
  })

  test('an instance follows its component, and text of its own is replaced in it', () => {
    const { editor, graph, pageId, add, find, textOf } = setup()
    const component = graph.createNode('COMPONENT', pageId)
    const label = add('pencil', {}, component.id)
    const follows = expectDefined(graph.createInstance(component.id, pageId), 'instance')
    const differs = expectDefined(graph.createInstance(component.id, pageId), 'instance')
    const [followsLabel] = graph.getChildren(follows.id)
    const [differsLabel] = graph.getChildren(differs.id)
    editor.updateNodeWithUndo(differsLabel.id, { text: 'my pencil' })

    expect(editor.replaceTextMatches(find('pencil'), 'pen', { keepCase: true })).toBe(3)
    expect([label.id, followsLabel.id, differsLabel.id].map(textOf)).toEqual([
      'pen',
      'pen',
      'my pen'
    ])
    expect(getNodeOrThrow(graph, follows.id).instanceOverrides.descendants.size).toBe(0)
  })

  test('text a variable decided lets go of it', () => {
    const { editor, graph, add, find } = setup()
    const collection = graph.createCollection('Copy')
    const variable = graph.createVariable('label', 'STRING', collection.id, 'pencil')
    const node = add('pencil')
    editor.bindVariable(node.id, 'text', variable.id)
    editor.replaceTextMatches(find('pencil'), 'pen', { keepCase: true })
    const { text, boundVariables } = getNodeOrThrow(graph, node.id)
    expect([text, boundVariables]).toEqual(['pen', {}])
  })

  test('lettering on a path keeps its text where its font is missing', () => {
    const { editor, add, find, textOf } = setup()
    const node = add('pencil', {
      fontFamily: 'No Such Font',
      textPathData: {
        network: { vertices: [], segments: [], regions: [] },
        normalizedSize: { x: 1, y: 1 },
        tValue: 0,
        forward: true
      }
    })
    expect(editor.replaceTextMatches(find('pencil'), 'pen', { keepCase: true })).toBe(0)
    expect(textOf(node.id)).toBe('pencil')
  })
})
