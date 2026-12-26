import {
  analyzeClusters,
  analyzeColors,
  analyzeOverlaps,
  analyzeSpacing,
  analyzeTypography,
  diffApply,
  diffShow,
  lint,
  lintFix
} from '#core/tools/analyze'
import {
  designToComponentMap,
  designToTokens,
  exportCode,
  importDesignTokens
} from '#core/tools/codegen'
import { addComment, getComments, replyToComment, resolveComment } from '#core/tools/comments'
import {
  createInstance,
  createConnectorTool,
  createShape,
  createSlice,
  createVector,
  exposeInstanceSwap,
  combineAsVariants,
  createSlot,
  fetchIconsTool,
  getBehaviour,
  importMermaid,
  importSVG,
  importWebPage,
  insertIcon,
  searchIconsTool,
  setBehaviour,
  setListingRole
} from '#core/tools/create'
import {
  setBlend,
  setConstraints,
  setEffects,
  setFont,
  setFontRange,
  setImageFill,
  setMinMax
} from '#core/tools/modify'
import {
  createPage,
  createPageFolder,
  listPageTree,
  movePageItem,
  removePageFolder,
  renamePageFolder
} from '#core/tools/pages'
import {
  diffJSX,
  getComponents,
  getCurrentPage,
  getDocumentInfo,
  getFontStatus,
  getPageTree,
  insertLibraryComponent,
  listAvailableFonts,
  listLibraries,
  listPages,
  getBounds,
  queryNodes,
  selectNodes,
  switchPage
} from '#core/tools/read'
import type { ToolDef } from '#core/tools/schema'
import { createSlides, getDeck, moveSlides, setAnimations, setSlides } from '#core/tools/slides'
import { createSpec, editSpec, getSpec, setSpec } from '#core/tools/specs'
import { getStatuses, setStatus } from '#core/tools/statuses'
import {
  arrangeNodes,
  cloneNodes,
  flattenNodes,
  groupNodes,
  nodeAncestors,
  nodeBindings,
  nodeReplaceWith,
  nodeToComponent,
  ungroupNodes
} from '#core/tools/structure'
import {
  bindVariable,
  createCollection,
  createVariable,
  deleteCollection,
  deleteVariable,
  getCollection,
  getVariable,
  getVariableModes,
  listCollections,
  listVariables,
  setVariable,
  setVariableMode
} from '#core/tools/variables'
import {
  booleanOperation,
  exportImage,
  exportPDF,
  exportSVG,
  pathGet,
  pathSet,
  pathTransform,
  viewportGet,
  viewportSet
} from '#core/tools/vector'

/**
 * Extended tools not in CORE_TOOLS — variables, vector ops, analysis,
 * codegen, advanced structure, path manipulation, etc.
 */
export const EXTENDED_TOOLS: ToolDef[] = [
  // Read (advanced)
  getPageTree,
  getCurrentPage,
  listPages,
  listPageTree,
  selectNodes,
  queryNodes,
  getComponents,
  listLibraries,
  insertLibraryComponent,
  switchPage,
  getBounds,
  getComments,
  addComment,
  replyToComment,
  resolveComment,
  // Specs
  createSpec,
  getSpec,
  editSpec,
  setSpec,
  getStatuses,
  setStatus,
  // Slides
  getDeck,
  createSlides,
  moveSlides,
  setSlides,
  setAnimations,
  getDocumentInfo,
  getFontStatus,
  listAvailableFonts,
  // Create (advanced)
  createShape,
  searchIconsTool,
  insertIcon,
  fetchIconsTool,
  combineAsVariants,
  createInstance,
  exposeInstanceSwap,
  createSlot,
  getBehaviour,
  setBehaviour,
  setListingRole,
  createPage,
  createPageFolder,
  renamePageFolder,
  removePageFolder,
  movePageItem,
  createVector,
  createSlice,
  createConnectorTool,
  importSVG,
  importMermaid,
  importWebPage,
  // Modify (advanced)
  setEffects,
  setFont,
  setConstraints,
  setMinMax,
  setFontRange,
  setBlend,
  setImageFill,
  // Structure (advanced)
  cloneNodes,
  groupNodes,
  ungroupNodes,
  flattenNodes,
  nodeToComponent,
  nodeAncestors,
  nodeBindings,
  nodeReplaceWith,
  arrangeNodes,
  // Variables
  listVariables,
  listCollections,
  getVariable,
  createVariable,
  setVariable,
  deleteVariable,
  bindVariable,
  setVariableMode,
  getVariableModes,
  getCollection,
  createCollection,
  deleteCollection,
  // Vector & export
  booleanOperation,
  pathGet,
  pathSet,
  pathTransform,
  viewportGet,
  viewportSet,
  exportSVG,
  exportPDF,
  exportImage,
  // Analyze & diff
  analyzeColors,
  analyzeTypography,
  lint,
  lintFix,
  analyzeSpacing,
  analyzeClusters,
  analyzeOverlaps,
  diffShow,
  diffApply,
  diffJSX,
  // Codegen
  designToTokens,
  importDesignTokens,
  designToComponentMap,
  exportCode
]
