import type { Page } from '@playwright/test'
import * as v from 'valibot'

import { OPEN_PENCIL_PLUGIN_ID } from '@open-pencil/scene-graph/plugin-data'
import { specBlockSchema, specContentSchema } from '@open-pencil/scene-graph/specs'

import { toolDriver } from './tool-driver'

export interface SpecState {
  id: string
  x: number
  y: number
  markdown: string
  /** Each block's kind and the text its layer shows, in order. */
  blocks: { id: string; kind: string; text: string }[]
}

const specContent = v.pipe(v.string(), v.parseJson(), specContentSchema)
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
            spec: entry(spec, 'spec'),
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
      return stored.map((spec) => ({
        id: spec.id,
        x: spec.x,
        y: spec.y,
        markdown: v.parse(specContent, spec.spec).source,
        blocks: spec.blocks.map((layer) => ({
          id: layer.id,
          kind: v.parse(specBlock, layer.block).kind,
          text: layer.text
        }))
      }))
    }
  }
}
