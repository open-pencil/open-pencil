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

    /** Setup: a frame named `name` on the page, away from the specs, for node blocks to copy. */
    addFrame(name: string, width: number, height: number): Promise<string> {
      return page().evaluate(
        ({ name, width, height }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
            name,
            x: 900,
            y: 0,
            width,
            height,
            fills: [
              { type: 'SOLID', color: { r: 0.2, g: 0.4, b: 1, a: 1 }, opacity: 1, visible: true }
            ]
          })
          return frame.id
        },
        { name, width, height }
      )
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
