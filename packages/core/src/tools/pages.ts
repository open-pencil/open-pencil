import * as v from 'valibot'

import * as folders from '#core/editor/pages/folders'
import { graphOf } from '#core/figma-api/graph'
import { defineTool } from '#core/tools/schema'

const folderIdSchema = v.pipe(v.string(), v.description('Folder ID from list_page_tree'))
const parentIdSchema = v.pipe(
  v.nullable(v.string()),
  v.description('Parent folder ID, or null for root')
)
const indexSchema = v.optional(
  v.pipe(
    v.number(),
    v.integer(),
    v.minValue(0),
    v.description('Final zero-based sibling index; omit to append')
  )
)

export const listPageTree = defineTool({
  name: 'list_page_tree',
  description:
    'List pages and folders in flat preorder, with page_id or folder_id, parent_id (null at root), zero-based sibling index and depth. For layers on a page use get_page_tree.',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({}),
  execute: (figma) => ({
    items: folders.getPageTree(graphOf(figma)).map(({ id, parentId, ...item }) => ({
      ...item,
      ...(item.kind === 'folder' ? { folder_id: id } : { page_id: id }),
      parent_id: parentId
    }))
  })
})

export const createPage = defineTool({
  name: 'create_page',
  description: 'Create a new page, optionally in a folder. Defaults to the end of the root list.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    name: v.pipe(v.string(), v.description('Page name')),
    folder_id: v.optional(parentIdSchema),
    index: indexSchema
  }),
  execute: (figma, { name, folder_id: parentId = null, index }) => {
    const graph = graphOf(figma)
    // Reject a bad destination before creating a page, including for callers without undo.
    if (parentId !== null || index !== undefined) {
      const items = folders.getPageTree(graph)
      if (
        parentId !== null &&
        !items.some((item) => item.kind === 'folder' && item.id === parentId)
      ) {
        throw new Error(`Page folder not found: ${parentId}`)
      }
      if (
        index !== undefined &&
        index > items.filter((item) => item.parentId === parentId).length
      ) {
        throw new Error('Page index exceeds the number of siblings')
      }
    }
    const page = figma.createPage()
    page.name = name
    if (parentId !== null || index !== undefined)
      folders.movePageItem(graph, page.id, parentId, index)
    return { id: page.id, name }
  }
})

export const createPageFolder = defineTool({
  name: 'create_page_folder',
  description:
    'Create a page folder at the root or inside another folder, optionally grouping existing pages.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    name: v.string(),
    parent_id: v.optional(parentIdSchema),
    index: indexSchema,
    page_ids: v.optional(
      v.pipe(v.array(v.string()), v.description('Page IDs to group in the folder'))
    )
  }),
  execute: (figma, { name, parent_id, index, page_ids }) => ({
    folder_id: folders.createPageFolder(graphOf(figma), name, parent_id, index, page_ids),
    name: name.trim()
  })
})

export const renamePageFolder = defineTool({
  name: 'rename_page_folder',
  description: 'Rename a page folder.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({ folder_id: folderIdSchema, name: v.string() }),
  execute: (figma, { folder_id, name }) => {
    folders.renamePageFolder(graphOf(figma), folder_id, name)
    return { folder_id, name: name.trim() }
  }
})

export const removePageFolder = defineTool({
  name: 'remove_page_folder',
  description: 'Remove a page folder, keeping its pages and subfolders in its place.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({ folder_id: folderIdSchema }),
  execute: (figma, { folder_id }) => {
    folders.removePageFolder(graphOf(figma), folder_id)
    return { folder_id }
  }
})

export const movePageItem = defineTool({
  name: 'move_page_item',
  description:
    'Move or reorder a page or folder. Use its page_id or folder_id from list_page_tree as item_id.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({ item_id: v.string(), parent_id: parentIdSchema, index: indexSchema }),
  execute: (figma, { item_id, parent_id, index }) => {
    folders.movePageItem(graphOf(figma), item_id, parent_id, index)
    return { item_id, parent_id }
  }
})
