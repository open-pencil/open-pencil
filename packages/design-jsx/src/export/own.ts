import type { SyntaxNode } from '@open-pencil/emit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { DEFAULT_CODE_SLOT, readCodeSlot } from '@open-pencil/scene-graph/code-components'
import {
  isGeneratedFrame,
  shapeWithTextLabel,
  type GeneratedFrameType
} from '@open-pencil/scene-graph/generated'

import { codeComponentProps, hasCodeComponentName } from '../code-components'
import {
  connectorLabelLayer,
  connectorProps,
  type ConnectorExportScope
} from '../figjam/connectors'
import { shapeWithTextProps } from '../figjam/shapes-with-text'
import { stickyBodyLayer, stickyProps } from '../figjam/stickies'
import { specProps } from '../specs'
import { withPropertyBindings } from './components/properties'
import { componentReferences } from './components/references'
import { positionProps, presenceProps } from './props'
import { textChildren } from './text'
import { plainValue, type JSXProp } from './value'

/** What an element written its own way holds: its props, and the text layer it writes as children. */
export interface OwnElement {
  props: JSXProp[]
  textLayer: SceneNode | null
}

/** An own element's text as children: plain, or with the `<Span>`s and `<Paragraph>`s `<Text>` writes. */
export function ownChildren(
  own: OwnElement,
  depth: number
): { children: SyntaxNode[]; inline: boolean } {
  if (!own.textLayer?.text) return { children: [], inline: true }
  return textChildren(own.textLayer, depth)
}

/**
 * The name an element named by its text writes: none while the layer still follows its text, and
 * its name once renamed, even to its text, so reading it back keeps the name from following it.
 */
function textNamedName(node: SceneNode): JSXProp[] {
  return node.autoRename ? [] : [['name', node.name]]
}

/**
 * The layers whose elements take props of their own rather than the layer props: every generated
 * frame, whose sublayers its element writes as props and text.
 */
/** What an own element reads from the export around it. */
export interface OwnElementScope {
  connectors?: ConnectorExportScope
  /** Each spec's Markdown by its ID, where the exporter read it fresh. */
  specMarkdown?: ReadonlyMap<string, string>
}

const OWN_ELEMENTS: Record<
  GeneratedFrameType,
  (graph: SceneGraph, node: SceneNode, scope: OwnElementScope) => OwnElement
> = {
  STICKY: (graph, node) => ({
    props: [
      ...textNamedName(node),
      ...positionProps(node, graph),
      ...stickyProps(graph, node).map(([key, value]): JSXProp => [key, plainValue(value)]),
      ...presenceProps(node)
    ],
    textLayer: stickyBodyLayer(graph, node)
  }),
  SHAPE_WITH_TEXT: (graph, node) => ({
    props: [
      ...textNamedName(node),
      ...positionProps(node, graph),
      ...shapeWithTextProps(graph, node),
      ...presenceProps(node)
    ],
    textLayer: shapeWithTextLabel(graph, node)
  }),
  // A spec writes its Markdown, which its blocks are drawn from.
  SPEC: (graph, node, scope) => ({
    props: [
      ...(node.name === 'Spec' ? [] : [['name', node.name] satisfies JSXProp]),
      ...positionProps(node, graph),
      ...specProps(graph, node, scope.specMarkdown?.get(node.id)).map(([key, value]): JSXProp => [
        key,
        plainValue(value)
      ]),
      ...presenceProps(node)
    ],
    textLayer: null
  }),
  // A code instance writes its component, which its sublayers are drawn from.
  COMPONENT_RENDER: (graph, node) => ({
    props: [
      ...(hasCodeComponentName(node) ? [] : [['name', node.name] satisfies JSXProp]),
      ...positionProps(node, graph),
      ...codeComponentProps(node).map(([key, value]): JSXProp => [key, plainValue(value)]),
      ...presenceProps(node)
    ],
    textLayer: null
  }),
  CONNECTOR: (graph, node, scope) => ({
    props: connectorProps(graph, node, scope.connectors).map(([key, value]): JSXProp => [
      key,
      plainValue(value)
    ]),
    textLayer: connectorLabelLayer(graph, node)
  })
}

/** The children of a code component that are its slot content; none for any other layer. */
export function codeSlotLayers(graph: SceneGraph, node: SceneNode): SceneNode[] {
  if (node.type !== 'COMPONENT_RENDER') return []
  return graph.getChildren(node.id).filter((child) => readCodeSlot(child) !== null)
}

/** `slot="footer"` for a layer that is content of a code component's slot other than its default. */
export function namedSlotProps(node: SceneNode): JSXProp[] {
  const slot = readCodeSlot(node)
  return slot === null || slot === DEFAULT_CODE_SLOT ? [] : [['slot', slot]]
}

/** What a layer whose element takes props of its own writes, or undefined for another layer. */
export function ownElement(
  graph: SceneGraph,
  node: SceneNode,
  scope: OwnElementScope = {}
): OwnElement | undefined {
  if (!isGeneratedFrame(node)) return undefined
  const own = OWN_ELEMENTS[node.type](graph, node, scope)
  // Its visibility can be a component property, as any layer's can.
  return { ...own, props: withPropertyBindings(own.props, node, graph, componentReferences(graph)) }
}
