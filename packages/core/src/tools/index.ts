export { CODEGEN_PROMPT } from './prompts'

export { getComponentCatalog, registerComponentCatalog } from './component-catalog'
export type {
  ComponentCatalog,
  ComponentCatalogInsertInput,
  ComponentCatalogLibraryAsset
} from './component-catalog'
export { ALL_TOOLS, CORE_TOOLS, EXTENDED_TOOLS } from './registry'
export { exportImage } from './vector'
export {
  defineTool,
  nodeToResult,
  nodeSummary,
  requireNode,
  NodeNotFoundError,
  toolChangesDocument,
  toolDeadline,
  SLOW_TOOL_DEADLINE_MS,
  toolFailure
} from './schema'
export type { ToolDef, ToolExecution, ToolCapability } from './schema'
export {
  isAtomicTool,
  isToolExposed,
  isToolForDocuments,
  toolInputFor,
  parseToolArgs,
  type ToolInterface,
  type ToolExposure
} from './schema'
export {
  jsonSchemaTarget,
  toolJSONSchema,
  toolNumber,
  toolNumberSchema,
  toolStandardJSONSchema
} from './schema'
export type { JSONSchemaTarget } from './schema'
export { toolsToAI, buildDebugLog } from './ai-adapter'
export type {
  ToolLogEntry,
  ToolDebugLog,
  AIAdapterOptions,
  ModelImage,
  StepBudget
} from './ai-adapter'
export {
  calcClusterConfidence,
  compileScript,
  diffDocuments,
  diffPageLayersJSX,
  documentText,
  mergeDocuments,
  ScriptError,
  wrapEvalCode
} from './analyze'
export type {
  AnalyzeClustersResult,
  AnalyzeColorsResult,
  AnalyzeOverlapsResult,
  AnalyzeSpacingResult,
  AnalyzeTypographyResult,
  DocumentDiff,
  DocumentDiffOptions,
  DocumentMerge,
  MergeConflict,
  LayerCluster,
  LayerJSXChange,
  SimilarColorCluster,
  SpacingValue,
  TypographyStyle
} from './analyze'
export type { DesignTokensResult, ExportCodeResult, ExportedCodeFile } from './codegen'
export type { AutomationDocumentSummary } from './documents'
export type { ListedVariable, ListVariablesResult } from './variables'
export type {
  DocumentInfoResult,
  DocumentPageInfo,
  FindNodesResult,
  GetNodeResult,
  ListPagesResult,
  PageTreeResult,
  QueryNodesResult,
  TreeEntry
} from './read'
export {
  VALID_OVERLAP_CATEGORIES,
  VALID_OVERLAP_SCOPES,
  VALID_OVERLAP_SEVERITIES,
  parseOverlapCategories,
  parseOverlapScope,
  parseOverlapSeverity
} from './analyze/overlaps/params'
export {
  photoPlacementOutputSchema,
  photoSearchOutputSchema,
  setPexelsAPIKey,
  setUnsplashAccessKey,
  type PhotoPlacementOutput,
  type PhotoSearchOutput,
  type StockPhoto
} from './stock-photo'
export {
  GenerationRefusedError,
  MAX_GENERATION_PROMPT_LENGTH,
  MAX_IMAGE_REFERENCES,
  setImageGenerator,
  setVectorGenerator,
  type AspectRatio,
  type ImageGenerationRequest,
  type ImageGenerator,
  type VectorGenerator
} from './generate'
export {
  MAX_WEB_SEARCH_QUERY_LENGTH,
  MAX_WEB_SEARCH_RESULTS,
  setWebSearchProvider,
  WebSearchRefusedError,
  type WebSearchProvider,
  type WebSearchResult
} from './web-search'
export {
  importMermaid,
  importSVG,
  importWebPage,
  setWebPageImporter,
  type WebPageImporter,
  type WebPageImportRequest
} from './create'
export { arrangeNodes } from './structure'
export {
  checkStockPhotoKey,
  getStockPhotoProvider,
  getStockPhotoProviders,
  registerStockPhotoProvider,
  unregisterStockPhotoProvider,
  setActiveStockPhotoProvider,
  type StockPhotoKeyCheck,
  type StockPhotoOrientation,
  type StockPhotoProvider,
  type StockPhotoResult,
  type StockPhotoSearchOptions
} from './stock-photo/providers'
