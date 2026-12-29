import { afterEach, describe, expect, test } from 'bun:test'

import {
  cardEditor,
  disposeCardEditors,
  fillMainSlot,
  firstPage,
  layerNamed,
  putPanelInItem,
  slotOf
} from '#core-tests/helpers/slot-card'

import { recordScriptUndo } from '#core/editor/history/script'
import { FigmaAPI } from '#core/figma-api'

afterEach(disposeCardEditors)

/** `Base` is in a component the slot `Body` of `Use` shows, so the first edit of `Body` renames it. */
async function setup() {
  const editor = await cardEditor()
  putPanelInItem(editor)
  fillMainSlot(editor)
  const { graph } = editor
  const figma = new FigmaAPI(graph)
  const useId = layerNamed(graph, 'Use').id
  const node = (name: string) => figma.wrapNode(layerNamed(graph, name, useId).id)
  const outline = () =>
    graph
      .flattenTree(firstPage(graph))
      .map(({ node }) => [node.id, node.type, node.parentId, node.componentId, node.opacity])
  const claimBody = () => node('Body').appendChild(figma.createRectangle())
  const makeCardSlotGrid = () => {
    const grid = figma.wrapNode(slotOf(graph, 'Card').id)
    grid.layoutMode = 'GRID'
    grid.gridColumnCount = 3
    grid.gridRowCount = 2
    graph.syncInstances(layerNamed(graph, 'Card').id)
  }
  return { editor, figma, node, outline, claimBody, makeCardSlotGrid }
}

describe('the first edit of a slot by a script', () => {
  test('goes back with triggerUndo, and a node held since before follows', async () => {
    const { figma, node, outline, claimBody } = await setup()
    const base = node('Base')
    const heldId = base.id
    const before = outline()
    const stop = recordScriptUndo(figma, figma.currentPage.id)
    claimBody()
    expect(base.id).not.toBe(heldId)
    figma.commitUndo()
    const claimed = outline()
    base.opacity = 0.5
    figma.triggerUndo()
    expect(outline()).toEqual(claimed)
    figma.triggerUndo()
    stop()
    expect(outline()).toEqual(before)
    expect([base.id, base.name]).toEqual([heldId, 'Base'])
  })

  test('taken back by the script leaves the selection through the undo and redo of the rest', async () => {
    const { editor, figma, node, claimBody } = await setup()
    const base = node('Base')
    editor.select([base.id])
    editor.recordEdit({ label: 'Script', selection: 'keep' }, () => {
      const stop = recordScriptUndo(figma, figma.currentPage.id)
      claimBody()
      figma.triggerUndo()
      stop()
      base.opacity = 0.5
    })
    editor.undoAction()
    editor.redoAction()
    expect([...editor.state.selectedIds]).toEqual([base.id])
  })

  test('keeps the node a script holds the one a lookup gives, through its undo and redo', async () => {
    const { editor, figma, node, claimBody } = await setup()
    const [base, item] = [node('Base'), node('Item')]
    const heldId = base.id
    expect(item.type).toBe('COMPONENT')
    editor.recordEdit({ label: 'Script' }, claimBody)
    expect(base.id).not.toBe(heldId)
    const claimedItem = node('Item')
    expect(claimedItem.type).toBe('INSTANCE')
    editor.undoAction()
    expect(base.id).toBe(heldId)
    expect(figma.getNodeById(heldId)).toBe(base)
    expect(node('Item')).toBe(item)
    editor.redoAction()
    expect(figma.getNodeById(base.id)).toBe(base)
    expect(node('Item')).toBe(claimedItem)
  })

  test('keeps the layers it renames in the selection of their page', async () => {
    const { figma, node, claimBody } = await setup()
    figma.currentPage.selection = [node('Base')]
    claimBody()
    expect(figma.currentPage.selection.map(({ name }) => name)).toEqual(['Base'])
  })

  test('puts a layer it renames in the cell appendChildAt names', async () => {
    const { node, makeCardSlotGrid } = await setup()
    makeCardSlotGrid()
    const base = node('Base')
    node('Body').appendChildAt(base, 1, 2)
    expect([base.gridRowAnchorIndex, base.gridColumnAnchorIndex]).toEqual([1, 2])
  })
})
