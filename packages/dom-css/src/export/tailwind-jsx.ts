import { es, jsx, type SyntaxNode } from '@open-pencil/emit'
import type { SceneGraph } from '@open-pencil/scene-graph'
import type { ShaderComponent, ShaderPreset } from '@open-pencil/scene-graph/shaders'

import type { DesignDocument, DesignElement, DesignNode } from '../types'
import { shaderEffectAttributes } from './components/shaders'
import { SHADER_UTILITIES } from './components/styling'
import { mergeClassNames, serializeTailwindClasses } from './html'
import { sceneNodeToDesignDocument, type SceneGraphToDesignOptions } from './projection'

/** Engine services the projection takes, such as drawing vector layers as SVG. */
type ProjectionServices = Pick<SceneGraphToDesignOptions, 'vectorElement'>

/** HTML attribute names that JSX spells differently. */
const JSX_ATTRIBUTE_NAMES: Record<string, string> = {
  class: 'className',
  for: 'htmlFor',
  'xlink:href': 'xlinkHref'
}

/** React spells SVG's dashed attributes in camel case, such as `fillRule`; data and ARIA stay. */
function jsxAttributeName(name: string): string {
  const named = JSX_ATTRIBUTE_NAMES[name]
  if (named) return named
  if (name.startsWith('data-') || name.startsWith('aria-')) return name
  return name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
}

/**
 * Scene text layers become paragraphs, whose margins Tailwind's preflight removes; text laid
 * out in blocks keeps the `<div>` that holds them.
 */
function tagName(node: DesignElement): string {
  return node.sourceSceneNode?.type === 'TEXT' && node.tagName === 'span' ? 'p' : node.tagName
}

function attributes(node: DesignElement, themeVariables: readonly string[]): SyntaxNode[] {
  const { class: className, ...attrs } = node.attrs
  const name = node.sourceSceneNode?.name
  const entries: [string, string | undefined][] = [
    ['data-name', name && name !== node.sourceSceneNode?.type ? name : undefined],
    ...Object.entries(attrs),
    ['className', mergeClassNames(className, serializeTailwindClasses(node, themeVariables))]
  ]
  return entries.flatMap(([key, value]) =>
    value === undefined ? [] : [jsx.attribute(jsxAttributeName(key), jsx.stringValue(value))]
  )
}

/**
 * A layer's shader as the `shaders` library's `<Shader>`, each effect a child with the preset's
 * props, with telemetry off as every OpenPencil export has it.
 */
function shaderElement(preset: ShaderPreset, depth: number): SyntaxNode {
  const effect =
    (at: number) =>
    (component: ShaderComponent): SyntaxNode =>
      jsx.element(
        component.type,
        shaderEffectAttributes(component),
        (component.children ?? []).map(effect(at + 1)),
        at
      )
  return jsx.element(
    'Shader',
    [
      jsx.attribute('className', jsx.stringValue(SHADER_UTILITIES)),
      jsx.attribute('disableTelemetry', null)
    ],
    preset.components.map(effect(depth + 1)),
    depth
  )
}

/** How many elements a shader prints, which no layer produced. */
function shaderElementCount(components: readonly ShaderComponent[] = []): number {
  return components.reduce(
    (count, component) => count + 1 + shaderElementCount(component.children),
    0
  )
}

function element(
  node: DesignElement,
  depth: number,
  themeVariables: readonly string[]
): SyntaxNode {
  const children = [
    ...(node.shader ? [shaderElement(node.shader.preset, depth + 1)] : []),
    ...node.children.map((child) => jsxNode(child, depth + 1, themeVariables))
  ]
  // A lone text child stays on the element's line.
  const inline = children.length === 1 && node.children[0]?.type === 'text'
  return jsx.element(tagName(node), attributes(node, themeVariables), children, depth, inline)
}

function jsxNode(node: DesignNode, depth: number, themeVariables: readonly string[]): SyntaxNode {
  return node.type === 'text' ? jsx.text(node.text) : element(node, depth, themeVariables)
}

/**
 * The `@keyframes` the elements' `animate-[…]` utilities name, as a `<style>` element: Tailwind
 * has no utility for a keyframes rule of the design's own.
 */
function keyframesElement(keyframes: readonly string[]): SyntaxNode {
  return jsx.element('style', [], [jsx.container(es.string(keyframes.join('\n')))], 0, true)
}

/** Print a design document as Tailwind JSX, one top-level element per block. */
export function designDocumentToTailwindJSX(document: DesignDocument): string {
  const themeVariables = document.tokens?.themeVariables() ?? []
  const blocks = document.children.map((node) => jsx.printJSX(jsxNode(node, 0, themeVariables)))
  if (document.keyframes) blocks.unshift(jsx.printJSX(keyframesElement(document.keyframes)))
  return blocks.join('\n\n')
}

/** Tailwind JSX for scene nodes, separated by blank lines. */
export function sceneNodesToTailwindJSX(
  graph: SceneGraph,
  nodeIds: string[],
  options: ProjectionServices = {}
): string {
  return sceneNodesToTailwindJSXWithLayers(graph, nodeIds, options).code
}

/** Tailwind JSX with the layer behind each element, in the order elements open. */
export interface TailwindJSXWithLayers {
  code: string
  /** One entry per JSX element in pre-order; `null` for an element no layer produced. */
  layerIds: Array<string | null>
}

function collectLayerIds(node: DesignNode, layerIds: Array<string | null>): void {
  if (node.type === 'text') return
  layerIds.push(node.sourceSceneNodeId ?? node.sourceSceneNode?.id ?? null)
  if (node.shader) {
    const count = 1 + shaderElementCount(node.shader.preset.components)
    for (let index = 0; index < count; index++) layerIds.push(null)
  }
  for (const child of node.children) collectLayerIds(child, layerIds)
}

export function sceneNodesToTailwindJSXWithLayers(
  graph: SceneGraph,
  nodeIds: string[],
  { vectorElement }: ProjectionServices = {}
): TailwindJSXWithLayers {
  const layerIds: Array<string | null> = []
  const blocks: string[] = []
  for (const id of nodeIds) {
    const document = sceneNodeToDesignDocument(graph, id, {
      includeSourceIds: false,
      vectorElement
    })
    const code = designDocumentToTailwindJSX(document)
    if (!code) continue
    blocks.push(code)
    // The `<style>` holding the block's keyframes is no layer's.
    if (document.keyframes) layerIds.push(null)
    for (const node of document.children) collectLayerIds(node, layerIds)
  }
  return { code: blocks.join('\n\n'), layerIds }
}
