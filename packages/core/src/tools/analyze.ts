export { analyzeClusters, calcClusterConfidence } from './analyze/clusters'
export type { AnalyzeClustersResult, LayerCluster } from './analyze/clusters'
export { analyzeColors } from './analyze/colors'
export type { AnalyzeColorsResult, SimilarColorCluster } from './analyze/colors'
export {
  diffApply,
  diffChanges,
  diffCreate,
  diffDocuments,
  diffPageLayersJSX,
  diffShow,
  diffVisual,
  documentText,
  mergeDocuments
} from './analyze/diff'
export type {
  DocumentDiff,
  DocumentDiffOptions,
  DocumentMerge,
  LayerJSXChange,
  MergeConflict
} from './analyze/diff'
export { evalCode, ScriptError } from './analyze/eval'
export { lint, lintFix } from './analyze/lint'
export { compileScript, wrapEvalCode } from './analyze/eval/wrap'
export { analyzeOverlaps, computeOverlaps } from './analyze/overlaps'
export type {
  AnalyzeOverlapsArgs,
  AnalyzeOverlapsResult,
  AnalyzeOverlapsSummary,
  OverlapCategory,
  OverlapIntersection,
  OverlapItem,
  OverlapNodeSummary,
  OverlapScope,
  OverlapSeverity
} from './analyze/overlaps'
export { analyzeSpacing } from './analyze/spacing'
export type { AnalyzeSpacingResult, SpacingValue } from './analyze/spacing'
export { analyzeTypography } from './analyze/typography'
export type { AnalyzeTypographyResult, TypographyStyle } from './analyze/typography'
