import type { SceneGraph, VariableLiteral } from '@open-pencil/scene-graph'
import {
  BEHAVIOUR_CONTRACTS,
  BEHAVIOUR_KINDS,
  type BehaviourKind,
  type BehaviourSpec
} from '@open-pencil/scene-graph/behaviours'
import type { CodeLink } from '@open-pencil/scene-graph/code-components'
import type { OkHCLColor, OkHCLPayload } from '@open-pencil/scene-graph/color'
import { parseVariableFormula } from '@open-pencil/scene-graph/variables'

import { exposeInstanceSwap } from '#core/figma-api/components'
import { graphOf } from '#core/figma-api/graph'
import type { FigmaAPI, FigmaNodeProxy } from '#core/figma-api/index'
import { writeVariableValue } from '#core/figma-api/variables'
import { fontManager } from '#core/text/font/manager'
import { documentFontStatus, type DocumentFontStatus } from '#core/text/font/status'
import { readMarkdown } from '#core/text/markdown'

import {
  getBehaviour,
  getListingRole,
  makeSlot,
  nodeOf,
  setBehaviour,
  setListingRole,
  type BehaviourHandle,
  type ListingRole,
  type NodeRef
} from './behaviours'
import { getCodeLink, setCodeLink } from './code-links'
import {
  addComment,
  getComment,
  getComments,
  type CommentFilter,
  type CommentHandle,
  type NewComment
} from './comments'
import {
  readFillOkHCL,
  readLayoutDirection,
  readStrokeOkHCL,
  readTextDirection,
  writeFillOkHCL,
  writeLayoutDirection,
  writeStrokeOkHCL,
  writeTextDirection,
  writeTextMarkdown
} from './nodes'
import {
  createSpec,
  getSpecMarkdown,
  replaceSpecMarkdown,
  writeSpecMarkdown,
  type NewSpec
} from './specs'
import { getStatus, listStatuses, setStatus, type StatusInfo } from './statuses'
import { bindVariable, unbindVariable, type VariableRef } from './variables'

export { BehaviourHandle, type ListingRole, type NodeRef } from './behaviours'
export type { NewSpec } from './specs'
export type { StatusInfo } from './statuses'
export type { VariableRef } from './variables'
export {
  CommentHandle,
  DEFAULT_COMMENT_AUTHOR,
  type CommentFilter,
  type NewComment
} from './comments'

/**
 * What OpenPencil adds to the Figma Plugin API for scripts, as the `openpencil` global next to
 * `figma`: features Figma has no API for, in the same style. It edits the same document as the
 * `figma` it is made for.
 */
export class OpenPencilAPI {
  readonly #figma: FigmaAPI
  readonly #graph: SceneGraph

  constructor(figma: FigmaAPI) {
    this.#figma = figma
    this.#graph = graphOf(figma)
  }

  /**
   * Set a token formula by collection, variable and optional mode names. References use
   * `{variable/name}` or `{Collection::variable/name}` and persist by ID; a true/false formula
   * can compare numbers, as in `{width} > 600 and not {loading}`, and `if()`, `text()` and
   * `truthy()` pick values, write text, and test text or numbers, as in
   * `if({compact}, "Hi", "Hello, " + {name})`.
   */
  setVariableFormula(
    collectionName: string,
    variableName: string,
    source: string,
    modeName?: string
  ): VariableLiteral {
    const graph = this.#graph
    const collections = graph.getLiveCollections().filter((item) => item.name === collectionName)
    const collection = collections.at(0)
    if (!collection || collections.length !== 1)
      throw new Error(`Unknown or ambiguous collection: ${collectionName}`)
    const variables = graph
      .getLiveVariables()
      .filter((item) => item.collectionId === collection.id && item.name === variableName)
    const variable = variables.at(0)
    if (!variable || variables.length !== 1)
      throw new Error(`Unknown or ambiguous variable: ${variableName}`)
    const modes = collection.modes.filter((mode) =>
      modeName ? mode.name === modeName : mode.modeId === collection.defaultModeId
    )
    const mode = modes.at(0)
    if (!mode || modes.length !== 1) throw new Error(`Unknown or ambiguous mode: ${modeName}`)
    const { value, resolved } = parseVariableFormula(graph, variable.id, mode.modeId, source)
    writeVariableValue(graph, variable, mode.modeId, value)
    return resolved
  }

  /**
   * Bind a layer field to a variable from `figma.variables`, as the layer panel does:
   * fields by OpenPencil's names, such as `'text'`, `'visible'`, `'opacity'` or `'fills/0/color'`.
   * Text content takes a text or number variable, a number shown as text; visibility takes a
   * boolean, or text that shows the layer unless it is empty or reads false, no or off.
   */
  bindVariable(node: NodeRef, field: string, variable: VariableRef): void {
    bindVariable(this.#graph, node, field, variable)
  }

  /** Let a layer field go of its variable, keeping the value the variable last gave it. */
  unbindVariable(node: NodeRef, field: string): void {
    unbindVariable(this.#graph, node, field)
  }

  /** The behaviour kinds, after Reka UI's primitives, with the values and parts each binds. */
  get behaviourKinds() {
    return BEHAVIOUR_KINDS.map((kind) => ({ kind, ...structuredClone(BEHAVIOUR_CONTRACTS[kind]) }))
  }

  /** The behaviour a node's main component keeps, or null; a variant reads its set's. */
  getBehaviour(node: NodeRef): BehaviourHandle | null {
    return getBehaviour(this.#graph, node)
  }

  /**
   * Give a main component or component set a behaviour, replacing any it has: a kind alone, or
   * a spec naming its properties and slots, such as
   * `{ kind: 'switch', values: { value: 'State' }, parts: { thumb: 'Thumb' }, states: 'Interaction' }`.
   */
  setBehaviour(node: NodeRef, spec: BehaviourKind | BehaviourSpec): BehaviourHandle {
    return setBehaviour(this.#graph, node, spec)
  }

  /**
   * What a layer of a dropdown menu's or select's listing is: `item`, or a `group`, `label`,
   * or `separator`, as Reka's and Radix's parts. The layer must be a child of the slot the
   * control lists, or of a group there, in the main component.
   */
  getListingRole(node: NodeRef): ListingRole {
    return getListingRole(this.#graph, node)
  }

  /** Make a layer of a dropdown menu's or select's listing an item, group, label, or separator. */
  setListingRole(node: NodeRef, role: ListingRole): void {
    setListingRole(this.#graph, node, role)
  }

  /** Make a frame of a main component a slot, as Create slot does; returns the slot's name. */
  createSlot(frame: NodeRef): string {
    return makeSlot(this.#graph, frame)
  }

  /**
   * Where a main component's or component set's code is, or null when it does not say; a variant
   * reads its set's.
   */
  getCodeLink(node: NodeRef): CodeLink | null {
    return getCodeLink(this.#graph, node)
  }

  /**
   * Say where a main component's or component set's code is, such as
   * `{ path: 'src/ui/Button.tsx', export: 'Button' }`, or take that off with null. The path is
   * from the repository's root; `repository` is its address when the document is kept apart.
   */
  setCodeLink(node: NodeRef, link: CodeLink | null): void {
    setCodeLink(this.#graph, node, link)
  }

  /**
   * The document's comment threads, oldest first: all of them, or only resolved or open ones,
   * one page's, or those a person started or replied to, such as `{ resolved: false }`.
   */
  getComments(filter?: CommentFilter): CommentHandle[] {
    return getComments(this.#graph, filter)
  }

  getComment(id: string): CommentHandle | null {
    return getComment(this.#graph, id)
  }

  /**
   * Leave a comment pinned on a layer, `{ node }`, which it then follows, or at a point of a
   * page, `{ page, x, y }`; the current page by default. `author` names who wrote it.
   */
  addComment(text: string, options?: NewComment): CommentHandle {
    return addComment(this.#graph, this.#figma.currentPageId, text, options)
  }

  /**
   * The document's statuses, such as Ready for dev or the team's own Approved, with each one's
   * color and the status Figma shows for it, if any.
   */
  get statuses(): StatusInfo[] {
    return listStatuses(this.#graph)
  }

  /** The name of the status a section, frame, component, set or instance shows, or null. */
  getStatus(node: NodeRef): string | null {
    return getStatus(this.#graph, node)
  }

  /**
   * Give a layer one of the document's statuses by name, or clear it with null. Only sections,
   * frames, components, sets and instances directly on a page or in a section take one.
   */
  setStatus(node: NodeRef, status: string | null): void {
    setStatus(this.#graph, node, status)
  }

  /**
   * Expose a swap on instances as one INSTANCE_SWAP property, offering the candidate components;
   * returns the layer that holds the property.
   */
  exposeInstanceSwap(
    instances: readonly NodeRef[],
    candidates: readonly NodeRef[],
    propertyName = 'Instance'
  ): FigmaNodeProxy {
    const proxies = (refs: readonly NodeRef[]) =>
      refs.map((ref) => this.#figma.wrapNode(nodeOf(this.#graph, ref).id))
    const host = exposeInstanceSwap(
      this.#graph,
      proxies(instances),
      proxies(candidates),
      propertyName
    )
    return this.#figma.wrapNode(host.id)
  }

  /**
   * Whether the current page's fonts are faithfully available: requested faces, where each
   * loaded from, substitutions, why an installed face could not load, and the layers affected.
   */
  getFontStatus(): DocumentFontStatus {
    return documentFontStatus(
      this.#graph,
      this.#figma.currentPageId,
      fontManager,
      this.#figma.renderer?.editingTextId ?? null
    )
  }

  /** A fill's OkHCL color, which the color picker keeps beside its RGB, or null. */
  getFillOkHCL(node: NodeRef, index = 0): OkHCLPayload | null {
    return readFillOkHCL(this.#graph, node, index)
  }

  /** Set a fill's color in OkHCL; its RGB follows in the document's color space. */
  setFillOkHCL(node: NodeRef, color: OkHCLColor, index = 0): void {
    writeFillOkHCL(this.#graph, node, color, index)
  }

  getStrokeOkHCL(node: NodeRef, index = 0): OkHCLPayload | null {
    return readStrokeOkHCL(this.#graph, node, index)
  }

  setStrokeOkHCL(node: NodeRef, color: OkHCLColor, index = 0): void {
    writeStrokeOkHCL(this.#graph, node, color, index)
  }

  /** Which way a frame's auto layout runs: `AUTO`, `LTR` or `RTL`. */
  getLayoutDirection(node: NodeRef): string {
    return readLayoutDirection(this.#graph, node)
  }

  setLayoutDirection(node: NodeRef, direction: string): void {
    writeLayoutDirection(this.#graph, node, direction)
  }

  /** Which way a text runs: `AUTO`, `LTR` or `RTL`. */
  getTextDirection(node: NodeRef): string {
    return readTextDirection(this.#graph, node)
  }

  setTextDirection(node: NodeRef, direction: string): void {
    writeTextDirection(this.#graph, node, direction)
  }

  /**
   * Sets a text layer's text from Markdown, styled as FigJam styles Markdown typed into a text:
   * `#` and `##` headings bold at 2.5× and 1.5× the text's size, deeper ones bold at its size,
   * `**bold**`, `*italic*`, `~~strike~~`, `` `code` `` in Roboto Mono, links, lists, task boxes,
   * and quotes. Load the fonts it uses first, as for `characters`; await it, as Markdown is read
   * asynchronously.
   */
  async setTextMarkdown(node: NodeRef, markdown: string): Promise<void> {
    // Comark reads outside the script's open edit, so nothing done meanwhile joins its step.
    const read = await this.#graph.waitOutsideEdit(readMarkdown([markdown]))
    writeTextMarkdown(this.#graph, node, markdown, read)
  }

  /**
   * Places a spec, a Markdown document on the canvas drawn as one layer per block, on the
   * current page or in `parent`. Blocks are Comark Markdown: headings, paragraphs, lists, task
   * lists, quotes, code, rules, and `::instance{component="Button" variant="Primary"}` for an
   * instance with the props design JSX's `<Instance>` takes.
   */
  async createSpec(markdown: string, options: NewSpec = {}): Promise<FigmaNodeProxy> {
    const spec = await createSpec(this.#graph, this.#figma.currentPageId, markdown, options)
    return this.#figma.wrapNode(spec.id)
  }

  /** A spec's Markdown: each block's as written, or as Comark writes it from text typed into it. */
  async getSpecMarkdown(node: NodeRef): Promise<string> {
    return getSpecMarkdown(this.#graph, node)
  }

  /** Replaces a spec's Markdown; blocks that did not change keep their layers. */
  async setSpecMarkdown(node: NodeRef, markdown: string): Promise<void> {
    await writeSpecMarkdown(this.#graph, node, markdown)
  }

  /**
   * Replaces `oldText`, which must occur exactly once in the spec's Markdown, with `newText`,
   * and returns the new Markdown.
   */
  async editSpecMarkdown(node: NodeRef, oldText: string, newText: string): Promise<string> {
    return replaceSpecMarkdown(this.#graph, node, oldText, newText)
  }
}
