// SceneGraph → HTML and JSX without the CSS runtimes, so browsers can bundle it.
export {
  sceneGraphToDesignDocument,
  sceneNodeToDesignDocument,
  sceneNodesToDesignDocument,
  type SceneGraphToDesignOptions,
  type TextElementRenderer,
  type VectorElementRenderer
} from './projection'
export { SCROLLER, screenWithScrolling } from './scrolling'
export type { MaskImage, MaskImageRenderer } from './masks'
export type { DrawingPaintValues } from './motion/vector'
export { LOTTIE_SOURCE_ATTRIBUTE, type LottieFileSource } from './lottie'
export { exportHTMLBundle } from './bundle'
export { deckDocument, isWholeDeck } from './deck'
export {
  designDocumentToTailwindJSX,
  sceneNodesToTailwindJSX,
  sceneNodesToTailwindJSXWithLayers,
  type TailwindJSXWithLayers
} from './tailwind-jsx'
export { serializeHTML, serializeNode } from './html'
export { CORNER_SHAPE_SUPPORT, splitSupported } from '../supports'
export { isShadowCarrier, SHADOW_CARRIER_ATTRIBUTE } from '../shadow-carrier'
export {
  LAYER_COMPONENT_FRAMEWORKS,
  layerComponents,
  layerMarkup,
  type LayerComponent,
  type LayerComponentFramework,
  type LayerMarkup
} from './components/layers'
export { COMPONENT_STYLINGS, type ComponentStyling } from './components/styling'
export * from '../tokens'
export * from '../behaviours'
export type { ExportHTMLBundle, ExportHTMLBundleOptions } from './bundle'
export type { ExportHTMLFile } from './bundle/files'
export type { WebFontFaceAsset, WebFontFaceRequest, WebFontFaceResolver } from './bundle/fonts'
export type { DesignDocument, DesignElement, DesignNode, LayerMotion, MotionEase } from '../types'
