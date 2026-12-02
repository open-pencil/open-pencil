import type { Page } from '@playwright/test'

/** The IDs of the animated frame `addAnimatedFrame` builds. */
export interface AnimatedFrame {
  frame: string
  card: string
  dot: string
}

/**
 * A frame with motion in the open document: a card that slides and fades in, keyed, and a dot
 * the Rotation preset turns in, and the Motion playhead over it.
 */
export function motionDriver(page: () => Page) {
  /** A layer's keyframes on `address`, their times and number values to the hundredth. */
  const keyframes = (id: string, address: string) =>
    page().evaluate(
      ([id, address]) =>
        window.openPencil
          ?.getStore?.()
          .graph.getNode(id)
          ?.keyframeTracks[address]?.keyframes.map((k) => ({
            time: Math.round(k.time * 1000) / 1000,
            value: k.value.type === 'FLOAT' ? Math.round(k.value.value * 100) / 100 : null
          })),
      [id, address] as const
    )

  return {
    /** Builds the frame on the current page and selects it. */
    async addAnimatedFrame(): Promise<AnimatedFrame> {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        const solid = (r: number, g: number, b: number) => [
          { type: 'SOLID' as const, color: { r, g, b, a: 1 }, opacity: 1, visible: true }
        ]
        const linear = { easing: 'LINEAR' as const }
        const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
          name: 'Hero',
          width: 480,
          height: 320,
          fills: solid(1, 1, 1)
        })
        const card = store.graph.createNode('RECTANGLE', frame.id, {
          name: 'Card',
          x: 40,
          y: 40,
          width: 120,
          height: 80,
          fills: solid(0.2, 0.4, 1),
          keyframeTracks: {
            'motion/translationX': {
              operation: 'OFFSET',
              keyframes: [
                { time: 0, value: { type: 'FLOAT', value: 0 }, easing: linear },
                { time: 0.6, value: { type: 'FLOAT', value: 160 }, easing: linear },
                { time: 1.4, value: { type: 'FLOAT', value: 260 }, easing: linear }
              ]
            },
            opacity: {
              operation: 'SET',
              keyframes: [
                { time: 0, value: { type: 'FLOAT', value: 0 }, easing: linear },
                { time: 0.8, value: { type: 'FLOAT', value: 1 }, easing: linear }
              ]
            }
          }
        })
        const dot = store.graph.createNode('ELLIPSE', frame.id, {
          name: 'Dot',
          x: 300,
          y: 200,
          width: 60,
          height: 60,
          fills: solid(1, 0.4, 0.2),
          motionPresets: [{ kind: 'rotation', settings: { duration: 0.8 }, offset: 0.4 }]
        })
        store.select([frame.id])
        return { frame: frame.id, card: card.id, dot: dot.id }
      })
    },

    /** Where the playhead stands, in seconds, or null outside Motion. */
    async playhead(): Promise<number | null> {
      return page().evaluate(
        () => window.openPencil?.getStore?.().state.motionPlayhead?.time ?? null
      )
    },

    /** Where a layer stands on its parent's x axis. */
    async x(id: string): Promise<number | undefined> {
      return page().evaluate((id) => window.openPencil?.getStore?.().graph.getNode(id)?.x, id)
    },

    /** When a layer's keyframes on `address` play, in seconds, to the millisecond. */
    async keyframeTimes(id: string, address: string): Promise<number[] | undefined> {
      return (await keyframes(id, address))?.map((keyframe) => keyframe.time)
    },

    /** The values a layer's keyframes on `address` hold, for number tracks. */
    async keyframeValues(id: string, address: string): Promise<(number | null)[] | undefined> {
      return (await keyframes(id, address))?.map((keyframe) => keyframe.value)
    },

    /** Where each of a layer's presets starts and how long it plays, to the millisecond. */
    async presets(id: string): Promise<{ offset: number; duration: unknown }[] | undefined> {
      return page().evaluate(
        (id) =>
          window.openPencil
            ?.getStore?.()
            .graph.getNode(id)
            ?.motionPresets.map((p) => ({
              offset: Math.round(p.offset * 1000) / 1000,
              duration: p.settings.duration
            })),
        id
      )
    },

    /** Puts the playhead of the frame's timeline at `seconds`. */
    async seek(frame: string, seconds: number): Promise<void> {
      await page().evaluate(
        ([frame, seconds]) => window.openPencil?.getStore?.().setMotionPlayhead(frame, seconds),
        [frame, seconds] as const
      )
    },

    /** Takes the last step back. */
    async undo(): Promise<void> {
      await page().evaluate(() => window.openPencil?.getStore?.().undo.undo())
    },

    /** The selected layers' IDs. */
    async selection(): Promise<string[]> {
      return page().evaluate(() => [...(window.openPencil?.getStore?.().state.selectedIds ?? [])])
    },

    /** Where a layer stands on its parent's y axis. */
    async y(id: string): Promise<number | undefined> {
      return page().evaluate((id) => window.openPencil?.getStore?.().graph.getNode(id)?.y, id)
    },

    /** A layer's own width. */
    async width(id: string): Promise<number | undefined> {
      return page().evaluate((id) => window.openPencil?.getStore?.().graph.getNode(id)?.width, id)
    },

    /** A layer's own rotation, in degrees. */
    async rotation(id: string): Promise<number | undefined> {
      return page().evaluate(
        (id) => window.openPencil?.getStore?.().graph.getNode(id)?.rotation,
        id
      )
    },

    /** Selects layers, as a click on the canvas would. */
    async select(ids: string[]): Promise<void> {
      await page().evaluate((ids) => window.openPencil?.getStore?.().select(ids), ids)
    },

    /** Takes the frame away and leaves Motion, for the tests after. */
    async close(frame: AnimatedFrame | undefined) {
      await page().evaluate((id) => {
        const store = window.openPencil?.getStore?.()
        if (!store) return
        store.clearMotionPlayhead()
        if (id) store.graph.deleteNode(id)
        store.select([])
        store.undo.clear()
      }, frame?.frame)
    }
  }
}
