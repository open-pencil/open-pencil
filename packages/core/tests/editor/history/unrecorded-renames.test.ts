import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '#core/editor'

const opened: Editor[] = []

afterEach(() => {
  for (const editor of opened.splice(0)) editor.dispose()
})

function setup() {
  const editor = createEditor()
  opened.push(editor)
  const pageId = editor.state.currentPageId
  const card = editor.graph.createNode('RECTANGLE', pageId, { x: 0, width: 100, height: 50 })
  const other = editor.graph.createNode('RECTANGLE', pageId, { x: 0, width: 10, height: 10 })
  return { editor, card, other }
}

describe('layers renamed where history cannot follow them', () => {
  test('a rename outside every edit clears the history, which named the layers by id', () => {
    const { editor, card, other } = setup()
    const cardId = card.id
    editor.recordEdit({ label: 'Move' }, () => editor.graph.updateNode(cardId, { x: 40 }))
    // A renamed node keeps its object, whose id changes with it.
    editor.graph.runOutsideEdits(() => {
      editor.graph.renameNodes(new Map([[cardId, 'moved']]))
      editor.graph.renameNodes(new Map([[other.id, cardId]]))
    })

    expect(editor.undo.canUndo).toBe(false)
    // Undo leaves the layer that took the id alone.
    editor.undoAction()
    expect(editor.graph.getNode(cardId)?.width).toBe(10)
    expect(editor.graph.getNode('moved')?.x).toBe(40)
  })

  test('a rename an edit records stays in its step, and undo puts the id back', () => {
    const { editor, card } = setup()
    const cardId = card.id
    editor.recordEdit({ label: 'Rename' }, () =>
      editor.graph.renameNodes(new Map([[cardId, 'renamed']]))
    )

    expect(editor.undo.undo()).toBe('Rename')
    expect(editor.graph.getNode(cardId)?.width).toBe(100)
    expect(editor.graph.getNode('renamed')).toBeUndefined()
  })

  test('an edit that waits while another renames its layers leaves no step', async () => {
    const { editor, card, other } = setup()
    const cardId = card.id
    editor.recordEdit({ label: 'Earlier' }, () => editor.graph.updateNode(other.id, { y: 5 }))
    const font = Promise.withResolvers<undefined>()

    const waiting = editor.recordEditAsync({ label: 'Agent' }, async () => {
      editor.graph.updateNode(cardId, { width: 120 })
      await editor.graph.waitOutsideEdit(font.promise)
    })
    editor.recordEdit({ label: 'Rename' }, () =>
      editor.graph.renameNodes(new Map([[cardId, 'renamed']]))
    )
    font.resolve(undefined)
    await waiting

    // The steps before named the card by the id it left, and the waiting edit's would too.
    expect(editor.undo.undo()).toBe('Rename')
    expect(editor.undo.canUndo).toBe(false)
    expect(editor.graph.getNode(cardId)?.width).toBe(120)
  })

  test('an edit that waits while another renames layers it never touched keeps its step', async () => {
    const { editor, card, other } = setup()
    const font = Promise.withResolvers<undefined>()

    const waiting = editor.recordEditAsync({ label: 'Agent' }, async () => {
      editor.graph.updateNode(card.id, { width: 120 })
      await editor.graph.waitOutsideEdit(font.promise)
    })
    editor.recordEdit({ label: 'Rename' }, () =>
      editor.graph.renameNodes(new Map([[other.id, 'renamed']]))
    )
    font.resolve(undefined)
    await waiting

    expect(editor.undo.undo()).toBe('Agent')
    expect(editor.graph.getNode(card.id)?.width).toBe(100)
  })

  test('an edit that fails after another renamed layers it never touched is rolled back', async () => {
    const { editor, card, other } = setup()
    const font = Promise.withResolvers<undefined>()

    const waiting = editor.recordEditAsync({ label: 'Agent' }, async () => {
      editor.graph.updateNode(card.id, { width: 120 })
      await editor.graph.waitOutsideEdit(font.promise)
      throw new Error('failed')
    })
    editor.recordEdit({ label: 'Rename' }, () =>
      editor.graph.renameNodes(new Map([[other.id, 'renamed']]))
    )
    font.resolve(undefined)
    await expect(waiting).rejects.toThrow('failed')

    expect(editor.graph.getNode(card.id)?.width).toBe(100)
    expect(editor.graph.getNode('renamed')?.width).toBe(10)
  })

  test('a failed edit puts nothing back onto a layer that took the id of one it removed', async () => {
    const { editor, card, other } = setup()
    const cardId = card.id
    const font = Promise.withResolvers<undefined>()

    const waiting = editor.recordEditAsync({ label: 'Agent' }, async () => {
      editor.graph.deleteNode(cardId)
      await editor.graph.waitOutsideEdit(font.promise)
      throw new Error('failed')
    })
    editor.recordEdit({ label: 'Rename' }, () =>
      editor.graph.renameNodes(new Map([[other.id, cardId]]))
    )
    font.resolve(undefined)
    await expect(waiting).rejects.toThrow('failed')

    expect(editor.graph.getNode(cardId)?.width).toBe(10)
  })

  test('an edit leaves no step when another layer takes the id of one it added and removed', async () => {
    const { editor } = setup()
    const pageId = editor.state.currentPageId
    const font = Promise.withResolvers<undefined>()

    const waiting = editor.recordEditAsync({ label: 'Agent' }, async () => {
      editor.graph.createNodeWithId('scratch', 'RECTANGLE', pageId, { width: 5 })
      editor.graph.deleteNode('scratch')
      await editor.graph.waitOutsideEdit(font.promise)
    })
    editor.recordEdit({ label: 'Add' }, () => {
      const added = editor.graph.createNode('RECTANGLE', pageId, { width: 10 })
      editor.graph.renameNodes(new Map([[added.id, 'scratch']]))
    })
    font.resolve(undefined)
    await waiting

    // A step of the waiting edit would hold the other layer as its own, and undo would delete it.
    expect(editor.graph.getNode('scratch')?.width).toBe(10)
    expect(editor.undo.undo()).toBe('Add')
    expect(editor.undo.canUndo).toBe(false)
  })

  test('an edit that lost track of its layers and renames more clears the history', async () => {
    const { editor, card } = setup()
    const font = Promise.withResolvers<undefined>()

    const waiting = editor.recordEditAsync({ label: 'Agent' }, async () => {
      editor.graph.updateNode(card.id, { width: 120 })
      await editor.graph.waitOutsideEdit(font.promise)
      editor.graph.renameNodes(new Map([['renamed', 'again']]))
    })
    editor.recordEdit({ label: 'Rename' }, () =>
      editor.graph.renameNodes(new Map([[card.id, 'renamed']]))
    )
    font.resolve(undefined)
    await waiting

    // The rename step names the card by an id the edit gave away, and no step records that.
    expect(editor.undo.canUndo).toBe(false)
    expect(editor.graph.getNode('again')?.width).toBe(120)
  })

  test('an edit that lost track of its layers reports its changes as unrecorded, not discarded', async () => {
    const { editor, card } = setup()
    const events: string[] = []
    editor.onEditorEvent('edit:discarded', () => events.push('discarded'))
    editor.onEditorEvent('edit:unrecorded', () => events.push('unrecorded'))
    const font = Promise.withResolvers<undefined>()

    const waiting = editor.recordEditAsync({ label: 'Agent' }, async () => {
      editor.graph.updateNode(card.id, { width: 120 })
      await editor.graph.waitOutsideEdit(font.promise)
    })
    editor.recordEdit({ label: 'Rename' }, () =>
      editor.graph.renameNodes(new Map([[card.id, 'renamed']]))
    )
    font.resolve(undefined)
    await waiting

    expect(events).toEqual(['unrecorded'])
  })
})
