export { tilesCanHoldPage } from '#core/canvas/renderer/tiles/planner'
export { computeContentBounds } from '#core/canvas/renderer/visual-bounds'
export {
  exportBounds,
  fittedLayerRenderer,
  rasterSize,
  renderNodesToImage,
  renderNodesToPixels,
  type RasterExportFormat,
  type ScaledLayerRender,
  type ExportFormat
} from './render'
export { MAX_RASTER_PIXELS, oversizedRaster, type RasterPixels } from './surface'
export {
  coverFrame,
  renderCover,
  renderThumbnail,
  thumbnailFrame,
  type ThumbnailFit,
  type ThumbnailFrame
} from './thumbnail'
export {
  headlessRenderer,
  withHeadlessExport,
  headlessRenderCover,
  headlessRenderNodes,
  headlessRenderThumbnail
} from './headless'
export { measureDocumentText, measureTextHeadlessly, stopMeasuringTextHeadlessly } from './measure'
export {
  createCanvasKitRasterCodec,
  reencodeImage,
  type RasterCodec,
  type RGBAImage
} from './pixels'
export { comparePNGs, type PixelComparison, type PixelComparisonOptions } from './compare'
export { renderRegionToImage, type RegionRenderOptions } from './region'
export { readCachedThumbnail, renderCachedThumbnail } from './cached'
