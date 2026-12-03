import type { Page } from '@playwright/test'
import * as v from 'valibot'

import { OPEN_PENCIL_PLUGIN_ID } from '@open-pencil/scene-graph/plugin-data'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { joinSpecBlocks, specBlockSchema } from '@open-pencil/scene-graph/specs'

import { toolDriver } from './tool-driver'

export interface SpecState {
  id: string
  x: number
  y: number
  /** The Markdown its blocks recorded, which a block typed into records once Comark wrote it. */
  markdown: string
  /** Each block's kind and the text its layer shows, in order. */
  blocks: { id: string; kind: string; text: string }[]
}

const specBlock = v.pipe(v.string(), v.parseJson(), specBlockSchema)

/** Specs on a page shown at 100% with its origin 100 px into the canvas. */
export function specDriver(page: () => Page) {
  const tools = toolDriver(page, 'SPEC', 'Show Spec')
  return {
    ...tools,

    /** Setup: a spec of `markdown` with its top-left at a page point, as dropping a file places one. */
    add(markdown: string, x: number, y: number) {
      return page().evaluate(
        async ({ markdown, x, y }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          await store.placeSpecMarkdown(store.state.currentPageId, { x, y }, markdown)
          store.clearSelection()
        },
        { markdown, x, y }
      )
    },

    /** Setup: an empty component named `name` on the page, away from the specs, for blocks to name. */
    addComponent(name: string, width: number, height: number) {
      return page().evaluate(
        ({ name, width, height }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          store.graph.createNode('COMPONENT', store.state.currentPageId, {
            name,
            x: 900,
            y: 0,
            width,
            height
          })
        },
        { name, width, height }
      )
    },

    /** Setup: a colour variable named `name` in a collection named `collection`; its ID. */
    addColorVariable(collection: string, name: string, color: { r: number; g: number; b: number }) {
      return page().evaluate(
        ({ collection, name, color }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          const owner =
            store.graph.getLiveCollections().find((item) => item.name === collection) ??
            store.graph.createCollection(collection)
          return store.graph.createVariable(name, 'COLOR', owner.id, { ...color, a: 1 }).id
        },
        { collection, name, color }
      )
    },

    /** Edits a colour variable's value in its collection's default mode, as the dialog does. */
    setColorVariable(id: string, color: { r: number; g: number; b: number }) {
      return page().evaluate(
        ({ id, color }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          const variable = store.graph.variables.get(id)
          const collection = variable && store.graph.variableCollections.get(variable.collectionId)
          if (!collection) throw new Error(`Missing variable ${id}`)
          store.updateVariableValue(id, collection.defaultModeId, { ...color, a: 1 })
        },
        { id, color }
      )
    },

    /** Setup: a spec of `markdown` at a page point, selected alone unless `select` is false; its ID. */
    place(markdown: string, at: Vector = { x: 0, y: 0 }, select = true): Promise<string> {
      return page().evaluate(
        async ({ text, at, select }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          const spec = await store.placeSpecMarkdown(store.state.currentPageId, at, text)
          store.select(select ? [spec.id] : [])
          return spec.id
        },
        { text: markdown, at, select }
      )
    },

    /** Selects a spec alone, as clicking it on the canvas does. */
    select(specId: string): Promise<void> {
      return page().evaluate((id) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        store.select([id])
      }, specId)
    },

    /** Replaces a spec's Markdown from outside the Code tab, as an agent or the canvas does. */
    setMarkdown(specId: string, markdown: string): Promise<void> {
      return page().evaluate(
        async ({ specId, markdown }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          await store.setSpecMarkdown(specId, markdown)
        },
        { specId, markdown }
      )
    },

    /** Undoes the newest step, as Edit → Undo does. */
    undo(): Promise<void> {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        store.undoAction()
      })
    },

    /** Probe: the IDs and words of a spec's block layers, in order. */
    blocks(specId: string): Promise<{ id: string; text: string }[]> {
      return page().evaluate((id) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        return store.graph.getChildren(id).map((layer) => ({ id: layer.id, text: layer.text }))
      }, specId)
    },

    /** Probe: the layer the code editor's cursor marks on the canvas, or null. */
    codeFocus(): Promise<string | null> {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        return store.state.codeFocusNodeId
      })
    },

    /** Probe: the type and rounded height of each block of the page's first spec; null for none. */
    blockSizes(): Promise<[string, number][] | null> {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        const spec = store.graph
          .getChildren(store.state.currentPageId)
          .find((node) => node.type === 'SPEC')
        if (!spec) return null
        return store.graph
          .getChildren(spec.id)
          .map((layer): [string, number] => [layer.type, Math.round(layer.height)])
      })
    },

    /** Probe: whether every text's faces are ready on the canvas, so its layout has settled. */
    fontsReady(): Promise<boolean> {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        const renderer = store?.renderer
        if (!store || !renderer) return false
        const texts = [...store.graph.getAllNodes()].filter((node) => node.type === 'TEXT')
        return texts.every((node) => renderer.nodeFontReadiness(node) === 'ready')
      })
    },

    /** Probe: the page point of a spec block's first line, `x` units in from its left. */
    blockPoint(specId: string, index: number, x = 40): Promise<Vector> {
      return page().evaluate(
        ({ specId, index, x }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          const block = store.graph.getChildren(specId).at(index)
          if (!block) throw new Error(`Spec ${specId} has no block ${index}`)
          const at = store.graph.getAbsolutePosition(block.id)
          return { x: at.x + x, y: at.y + 12 }
        },
        { specId, index, x }
      )
    },

    /** Probe: the page's specs, the last placed last, with their Markdown and blocks. */
    async specs(): Promise<SpecState[]> {
      const stored = await page().evaluate((pluginId) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        const entry = (
          node: { pluginData: { pluginId: string; key: string; value: string }[] },
          key: string
        ) =>
          node.pluginData.find((data) => data.pluginId === pluginId && data.key === key)?.value ??
          ''
        return store.graph
          .getChildren(store.state.currentPageId)
          .filter((node) => node.type === 'SPEC')
          .map((spec) => ({
            id: spec.id,
            x: spec.x,
            y: spec.y,
            blocks: store.graph.getChildren(spec.id).map((layer) => ({
              id: layer.id,
              block: entry(layer, 'specBlock'),
              text:
                layer.type === 'TEXT'
                  ? layer.text
                  : (store.graph.getChildren(layer.id).find((child) => child.type === 'TEXT')
                      ?.text ?? '')
            }))
          }))
      }, OPEN_PENCIL_PLUGIN_ID)
      return stored.map((spec) => {
        const blocks = spec.blocks.map((layer) => ({
          ...v.parse(specBlock, layer.block),
          id: layer.id,
          text: layer.text
        }))
        return {
          id: spec.id,
          x: spec.x,
          y: spec.y,
          markdown: joinSpecBlocks(blocks),
          blocks: blocks.map(({ id, kind, text }) => ({ id, kind, text }))
        }
      })
    }
  }
}
