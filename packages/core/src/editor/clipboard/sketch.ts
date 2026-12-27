import { captureClipboardSnapshot, type ClipboardSnapshot } from './snapshot'

/** Layers copied in Sketch, which Sketch puts on the macOS pasteboard as its own type. */
export function createClipboardSketchActions() {
  /**
   * Builds the layers Sketch put on the clipboard as the Sketch reader builds a document's, ready
   * to paste as copied layers are, with the symbols, styles, and colour variables they use; null
   * when it holds none. `bytes` is the pasteboard's `SKETCH_PASTEBOARD_TYPE` data, which only a
   * host that reads the system pasteboard gets.
   */
  async function prepareSketchClipboard(bytes: Uint8Array): Promise<ClipboardSnapshot | null> {
    const { readSketchClipboardLayers } = await import('#core/io/formats/sketch/read')
    const graph = await readSketchClipboardLayers(bytes)
    const roots = graph.getChildren(graph.getPages()[0].id)
    return roots.length > 0 ? captureClipboardSnapshot(graph, roots) : null
  }

  return { prepareSketchClipboard }
}
