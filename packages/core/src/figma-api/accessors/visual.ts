import * as v from 'valibot'

import type { SceneGraph, SceneNode, Stroke } from '@open-pencil/scene-graph'
import { newStrokeGeometry } from '@open-pencil/scene-graph/node-defaults'
import { readShaderPaints, withShaderPaints } from '@open-pencil/scene-graph/shaders'
import { independentCornerChanges } from '@open-pencil/scene-graph/variables'
import { regionFillsDiffer } from '@open-pencil/scene-graph/vector-network'

import { visibleAccessor } from '#core/figma-api/accessors/grid'
import {
  fieldAccessor,
  raw,
  strokeOwner,
  updateNode,
  type NodeProxyInternals,
  type ProxyThis
} from '#core/figma-api/accessors/utils'
import {
  BLEND_MODES,
  fillsGainingGlass,
  parseFigmaEffects,
  toSceneEffect,
  toFigmaEffect,
  firstTextureOnly,
  type FigmaEffect
} from '#core/figma-api/effects'
import { graphOf } from '#core/figma-api/graph'
import {
  parseFigmaPaints,
  toFigmaPaint,
  withVideoPosters,
  type FigmaPaint
} from '#core/figma-api/paints'
import { finiteNumber } from '#core/figma-api/schema'
import {
  shaderReader,
  type FigmaShaderEffect,
  type ShaderWrites
} from '#core/figma-api/shaders/index'
import { getTextStyle } from '#core/figma-api/text/style'
import {
  effectBindings,
  paintBindings,
  setEffectBindings,
  setPaintBindings
} from '#core/figma-api/variables/bindings'
import { textStyleChanges } from '#core/text/character/style'

/**
 * `node`'s fills as Figma's plugin API reads them, each carrying the variable it is bound to. A
 * bound paint reads as it stores its color and opacity, which its variable writes into it when it
 * binds and whenever the color it gives the layer changes, as in Figma.
 */
export function figmaFills(node: SceneNode, graph: SceneGraph): FigmaPaint[] {
  const bound = paintBindings(node, 'fills')
  const shaders = shaderReader(graph)
  return node.fills.map(
    (fill, index) => shaders.paint(node, fill) ?? toFigmaPaint(fill, bound.get(index))
  )
}

/** `node`'s strokes as Figma's plugin API reads them, as {@link figmaFills} reads fills. */
export function figmaStrokes(node: SceneNode, graph: SceneGraph): FigmaPaint[] {
  const bound = paintBindings(node, 'strokes')
  const shaders = shaderReader(graph)
  return node.strokes.map(
    (stroke, index) => shaders.paint(node, stroke) ?? toFigmaPaint(stroke, bound.get(index))
  )
}

/**
 * `node`'s effects as Figma's plugin API reads them, carrying the variables they are bound to.
 * Bound values are read as the layer holds them, as bound sizes are: resolving bindings keeps them
 * current, and a layer scaled outside an instance keeps its scaled values until then, as in Figma.
 */
export function figmaEffects(
  node: SceneNode,
  graph: SceneGraph
): (FigmaEffect | FigmaShaderEffect)[] {
  const bound = effectBindings(node)
  const shaders = shaderReader(graph)
  return node.effects.flatMap((effect, index): (FigmaEffect | FigmaShaderEffect)[] => {
    if (effect.type !== 'SHADER') return [toFigmaEffect(effect, bound.get(index))]
    // A Shader effect whose preset or definition is gone draws nothing and reads as nothing.
    const shader = shaders.effect(node, effect)
    return shader ? [shader] : []
  })
}

/** The layer's plugin data with the shader entries a script's paints or effects brought. */
function withWrittenShaders(
  node: SceneNode,
  changes: Pick<Partial<SceneNode>, 'fills' | 'strokes' | 'effects'>,
  writes: ShaderWrites
): Pick<Partial<SceneNode>, 'pluginData'> {
  const fills = changes.fills ?? node.fills
  const strokes = changes.strokes ?? node.strokes
  const effects = changes.effects ?? node.effects
  const keeps = writes.shaders.length > 0 || readShaderPaints(node).length > 0
  return keeps
    ? { pluginData: withShaderPaints(node, [...fills, ...strokes], writes.shaders, effects) }
    : {}
}

function setFills(
  target: ProxyThis,
  internals: NodeProxyInternals,
  value: readonly FigmaPaint[],
  method: string
): void {
  const node = raw(target, internals)
  const writes: ShaderWrites = { graph: graphOf(target), shaders: [] }
  const fills = withVideoPosters(
    parseFigmaPaints(value, method, 'fills', { node, paints: node.fills, writes }),
    graphOf(target),
    node.fills
  )
  updateNode(target, internals, {
    ...(node.type === 'TEXT' ? textStyleChanges(node, { fills }) : { fills }),
    ...withWrittenShaders(node, { fills }, writes)
  })
  setPaintBindings(graphOf(target), raw(target, internals), 'fills', value)
}

/** Figma paints carry no geometry; a stroke takes the weight, alignment, and dashes the node keeps. */
function setStrokes(
  target: ProxyThis,
  internals: NodeProxyInternals,
  value: readonly FigmaPaint[],
  method: string
): void {
  const owner = strokeOwner(target, internals)
  const ownerNode = raw(owner, internals)
  const geometry = newStrokeGeometry(ownerNode)
  const { dashPattern, strokes: previous } = ownerNode
  const writes: ShaderWrites = { graph: graphOf(target), shaders: [] }
  const parsed = withVideoPosters(
    parseFigmaPaints(value, method, 'strokes', { node: ownerNode, paints: previous, writes }),
    graphOf(target),
    previous
  )
  const strokes = parsed.map((paint): Stroke => ({
    ...paint,
    weight: geometry.weight,
    align: geometry.align,
    dashPattern: dashPattern.length > 0 ? [...dashPattern] : undefined
  }))
  const kept = newStrokeGeometry({
    strokes,
    strokeWeight: geometry.weight,
    strokeAlign: geometry.align
  })
  updateNode(owner, internals, {
    strokes,
    strokeWeight: kept.weight,
    strokeAlign: kept.align,
    ...withWrittenShaders(ownerNode, { strokes }, writes)
  })
  setPaintBindings(graphOf(target), raw(owner, internals), 'strokes', value)
}

export function installVisualNodeProxyAccessors(
  prototype: object,
  internals: NodeProxyInternals,
  mixed: symbol
): void {
  Object.defineProperties(prototype, {
    fills: {
      // Text reads mixed while its characters are filled differently, and a vector while its
      // regions are; setting it fills them all.
      get(this: ProxyThis): readonly FigmaPaint[] | symbol {
        const node = raw(this, internals)
        // A region without paints of its own draws the layer's.
        if (node.type === 'VECTOR' && regionFillsDiffer(node.vectorNetwork, node.fills))
          return mixed
        if (node.type !== 'TEXT') return Object.freeze(figmaFills(node, graphOf(this)))
        const fills = getTextStyle(node, 'fills', mixed)
        // Text styles read for scripts already give Figma's paints.
        return typeof fills === 'symbol' ? fills : Object.freeze(fills as FigmaPaint[])
      },
      set(this: ProxyThis, value: readonly FigmaPaint[]) {
        setFills(this, internals, value, 'set_fills')
      }
    },
    strokes: {
      get(this: ProxyThis): readonly FigmaPaint[] {
        const owner = raw(strokeOwner(this, internals), internals)
        return Object.freeze(figmaStrokes(owner, graphOf(this)))
      },
      set(this: ProxyThis, value: readonly FigmaPaint[]) {
        setStrokes(this, internals, value, 'set_strokes')
      }
    },
    // Figma loads a pattern's source first; every node here is loaded, so these check and set as
    // `fills` and `strokes` do, throwing before they return.
    setFillsAsync: {
      value(this: ProxyThis, value: readonly FigmaPaint[]): Promise<void> {
        setFills(this, internals, value, 'setFillsAsync')
        return Promise.resolve()
      }
    },
    setStrokesAsync: {
      value(this: ProxyThis, value: readonly FigmaPaint[]): Promise<void> {
        setStrokes(this, internals, value, 'setStrokesAsync')
        return Promise.resolve()
      }
    },
    effects: {
      get(this: ProxyThis): readonly (FigmaEffect | FigmaShaderEffect)[] {
        return Object.freeze(figmaEffects(raw(this, internals), graphOf(this)))
      },
      set(this: ProxyThis, value: readonly FigmaEffect[]) {
        const node = raw(this, internals)
        const replaced = {
          effects: node.effects.map((effect) =>
            effect.type === 'SHADER' ? effect : toSceneEffect(toFigmaEffect(effect))
          ),
          boundVariables: node.boundVariables,
          variableBindingScales: node.variableBindingScales
        }
        const writes: ShaderWrites = { graph: graphOf(this), shaders: [] }
        const effects = parseFigmaEffects(value, { node, writes })
        const fills = fillsGainingGlass(node.effects, effects, node.fills)
        const changes: Partial<SceneNode> = { effects }
        if (fills) changes.fills = fills
        updateNode(this, internals, { ...changes, ...withWrittenShaders(node, changes, writes) })
        setEffectBindings(graphOf(this), raw(this, internals), firstTextureOnly(value), replaced)
      }
    },
    // Applied shared styles, as Figma exposes them; an assignment inside an instance is an override.
    opacity: {
      get(this: ProxyThis): number {
        return raw(this, internals).opacity
      },
      set(this: ProxyThis, value: unknown) {
        updateNode(this, internals, { opacity: finiteNumber(value, 'opacity') })
      }
    },
    visible: visibleAccessor(internals),
    locked: fieldAccessor(internals, 'locked', v.boolean()),
    blendMode: fieldAccessor(internals, 'blendMode', v.picklist(BLEND_MODES)),
    clipsContent: fieldAccessor(internals, 'clipsContent', v.boolean()),
    cornerRadius: {
      get(this: ProxyThis): number | symbol {
        const node = raw(this, internals)
        if (!node.independentCorners) return node.cornerRadius
        // Corners set or bound one by one read as one radius while they agree, as in Figma.
        const { topLeftRadius, topRightRadius, bottomLeftRadius, bottomRightRadius } = node
        const agree = [topRightRadius, bottomLeftRadius, bottomRightRadius].every(
          (radius) => radius === topLeftRadius
        )
        return agree ? topLeftRadius : mixed
      },
      set(this: ProxyThis, value: number | symbol) {
        if (value === mixed) return
        const radius = finiteNumber(value, 'cornerRadius')
        updateNode(this, internals, {
          cornerRadius: radius,
          topLeftRadius: radius,
          topRightRadius: radius,
          bottomRightRadius: radius,
          bottomLeftRadius: radius,
          independentCorners: false
        })
      }
    },
    topLeftRadius: cornerAccessor(internals, 'topLeftRadius'),
    topRightRadius: cornerAccessor(internals, 'topRightRadius'),
    bottomLeftRadius: cornerAccessor(internals, 'bottomLeftRadius'),
    bottomRightRadius: cornerAccessor(internals, 'bottomRightRadius'),
    cornerSmoothing: {
      get(this: ProxyThis): number {
        return raw(this, internals).cornerSmoothing
      },
      set(this: ProxyThis, value: unknown) {
        updateNode(this, internals, { cornerSmoothing: finiteNumber(value, 'cornerSmoothing') })
      }
    }
  })
}

function cornerAccessor(
  internals: NodeProxyInternals,
  field: 'topLeftRadius' | 'topRightRadius' | 'bottomLeftRadius' | 'bottomRightRadius'
): PropertyDescriptor {
  return {
    get(this: ProxyThis): number {
      return raw(this, internals)[field]
    },
    set(this: ProxyThis, value: unknown) {
      const radius = finiteNumber(value, field)
      updateNode(this, internals, {
        ...independentCornerChanges(raw(this, internals)),
        [field]: radius
      })
    }
  }
}
