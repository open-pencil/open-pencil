export { default as CanvasRoot } from '#vue/canvas/CanvasRoot.vue'
export { default as CanvasSurface } from '#vue/canvas/CanvasSurface.vue'
export { useCanvasContext } from '#vue/canvas/context'
export type { CanvasContext } from '#vue/canvas/context'
export {
  provideCodeComponentView,
  type CodeComponentViewProps
} from '#vue/canvas/islands/code-components'
export { default as PlayIslands } from '#vue/canvas/islands/IslandLayer.vue'
export { default as FlowScreen } from '#vue/canvas/islands/flow/FlowScreen.vue'
export { default as SlideIslands } from '#vue/canvas/islands/SlideIslands.vue'
export { useCanvasInput } from './useCanvasInput'
export { default as DocumentCanvas } from '#vue/canvas/viewer/DocumentCanvas.vue'
export { createViewerEditor } from '#vue/canvas/viewer/editor'
export { showDocument, type ShowDocumentOptions } from '#vue/canvas/viewer/show'
