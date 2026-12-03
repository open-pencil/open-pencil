import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import {
  collectLibraryUpdateGroups,
  scopeLibraryUpdateGroups
} from '@/app/libraries/updates/groups'

describe('library update page scopes', () => {
  test('filters grouped updates to the current page', () => {
    const graph = new SceneGraph()
    const firstPage = graph.getPages()[0]
    const secondPage = graph.addPage('Second')
    const first = graph.createNode('INSTANCE', firstPage.id)
    const second = graph.createNode('INSTANCE', secondPage.id)
    const editor = createEditorStore(graph)
    editor.state.currentPageId = firstPage.id
    const groups = [
      {
        libraryId: 'library',
        assetKey: 'button',
        name: 'Button',
        instanceIds: [first.id, second.id],
        currentPageCount: 2,
        allPagesCount: 2
      }
    ]

    expect(scopeLibraryUpdateGroups(editor, groups, false)[0]?.instanceIds).toEqual([first.id])
    expect(scopeLibraryUpdateGroups(editor, groups, true)[0]?.instanceIds).toHaveLength(2)
  })
})

describe('library update groups', () => {
  test('read no revision of a listed library the document has no instances of', async () => {
    const editor = createEditorStore(new SceneGraph())
    const reads: string[] = []
    const groups = await collectLibraryUpdateGroups(
      editor,
      [
        {
          libraryId: 'shadcn-ui',
          name: 'shadcn/ui',
          latestRevisionId: 'latest',
          publishedAt: '2026-12-01T00:00:00.000Z',
          assetCount: 43
        }
      ],
      async (libraryId) => {
        reads.push(libraryId)
        throw new Error('A library the document does not use was read')
      }
    )
    expect(groups).toEqual([])
    expect(reads).toEqual([])
  })
})
