import type { ColorProfile, SharedStyleKind, VariableType } from '@open-pencil/scene-graph'

export type Severity = 'error' | 'warning' | 'info' | 'off'

export type Category =
  | 'layout'
  | 'accessibility'
  | 'naming'
  | 'structure'
  | 'components'
  | 'design-tokens'
  | 'typography'

export interface RuleMeta {
  id: string
  severity: Severity
  category: Category
  description: string
}

/** Structured values behind a message, so interfaces can present it without parsing text. */
export type LintMessageData = Readonly<Record<string, string | number>>

/** Numeric layer properties a lint fix may set. */
export type LintFixProperty =
  | 'x'
  | 'y'
  | 'width'
  | 'height'
  | 'cornerRadius'
  | 'itemSpacing'
  | 'paddingTop'
  | 'paddingRight'
  | 'paddingBottom'
  | 'paddingLeft'
  | 'fontSize'

/**
 * A change that resolves a finding on the reported layer, kept as data so any interface can
 * preview, apply or serialize it.
 */
export type LintFix =
  | { kind: 'bind-variable'; path: string; variableId: string; variableName: string }
  | { kind: 'set'; changes: Readonly<Partial<Record<LintFixProperty, number>>> }
  /** Turns a group into a frame in place, keeping its children, bounds and look. */
  | { kind: 'convert-to-frame' }
  /** Deletes the layer with its children. */
  | { kind: 'delete' }

export interface LintMessage {
  ruleId: string
  severity: Exclude<Severity, 'off'>
  message: string
  nodeId: string
  nodeName: string
  nodePath: string[]
  suggest?: string
  data?: LintMessageData
  /** Keeps the design's intent, so it can be applied in bulk without review. */
  fix?: LintFix
  /** Changes the design's values; offered one finding at a time. */
  suggestions?: LintFix[]
}

/** A layer and one rule checked on it, as an ignore names them. */
export type LintTarget = Pick<LintMessage, 'nodeId' | 'ruleId'>

/** A rule a layer ignores, with what the rule reports on it now. */
export interface LintIgnored extends LintTarget {
  severity: Exclude<Severity, 'off'>
  /** The findings the ignore hides; none once the layer no longer has them. */
  messages: LintMessage[]
}

export interface LintResult {
  /** Findings to show; those a layer ignores are in `ignored` instead, and left out of counts. */
  messages: LintMessage[]
  errorCount: number
  warningCount: number
  infoCount: number
  /** Every enabled rule a checked layer ignores, in walk order. */
  ignored: LintIgnored[]
}

export interface LintConfig {
  extends?: string | string[]
  rules: Record<string, Severity | { severity: Severity; options?: Record<string, unknown> }>
}

export interface LintNode {
  id: string
  name: string
  type: string
  width: number
  height: number
  x: number
  y: number
  rotation: number
  skew: number
  flipX: boolean
  flipY: boolean
  visible: boolean
  locked: boolean
  opacity: number
  layoutMode: string
  layoutPositioning: 'AUTO' | 'ABSOLUTE'
  layoutGrow: number
  layoutAlignSelf: string
  primaryAxisSizing: string
  counterAxisSizing: string
  textAutoResize: string
  itemSpacing: number
  paddingTop: number
  paddingRight: number
  paddingBottom: number
  paddingLeft: number
  cornerRadius: number
  childIds: string[]
  componentId?: string
  text: string
  fontSize: number
  /**
   * The size and weight of every stretch of a text layer's characters: one per style run, and
   * the layer's own where no run covers the text.
   */
  textStyles?: { fontSize: number; fontWeight: number }[]
  styleRunCount: number
  boundVariables: Record<string, string>
  fills: Array<{
    type: string
    visible: boolean
    opacity: number
    color?: { r: number; g: number; b: number }
  }>
  strokes: Array<{
    visible: boolean
    opacity: number
    color?: { r: number; g: number; b: number }
  }>
  effects: Array<{
    type: string
    visible: boolean
    radius: number
  }>
  /** The shared text style this layer uses, when it has one. */
  textStyleId: string | null
  /** The shared effect style this layer uses, when it has one. */
  effectStyleId: string | null
  parent?: LintNode
}

/** The document's variables, which decide whether a rule suggesting a binding is actionable. */
export interface LintVariables {
  /** Number of local variables by type; a rule suggesting a binding needs a candidate to bind. */
  counts: Readonly<Record<VariableType, number>>
  /** Color variables by their resolved `#RRGGBB` value, for suggesting an exact match. */
  colorsByHex: ReadonlyMap<string, { id: string; name: string }>
}

export interface RuleContext {
  variables: LintVariables
  /** The profile the document's colors are in, which color rules read them in. */
  colorProfile: ColorProfile
  /** Whether `id`, a layer's style link, names a shared style of that kind in the document. */
  isSharedStyle(kind: SharedStyleKind, id: string | null): boolean
  report(issue: {
    node: LintNode
    message: string
    suggest?: string
    data?: LintMessageData
    fix?: LintFix
    suggestions?: LintFix[]
  }): void
  getConfig(): unknown
  getParent(node: LintNode): LintNode | null
  getChildren(node: LintNode): LintNode[]
}

export interface Rule {
  meta: RuleMeta
  match?: string[]
  check(node: LintNode, context: RuleContext): void
}
