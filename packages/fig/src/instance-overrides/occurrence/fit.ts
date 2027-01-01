import { convertStackSizing } from '#fig/node-change/convert'
import { VARIABLE_BINDING_FIELDS } from '#fig/node-change/variable/bindings'

import type { Vector } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

import { resizeFreeformOccurrence } from '../resize'
import { occurrences } from './path'
import type { SwappedFit } from './swapped'
import type { InstanceOccurrence } from './types'

type Axes = { x: boolean; y: boolean }

const NO_AXES: Axes = { x: false, y: false }

function huggedAxes(layer: NodeChange): Axes {
  const { layoutMode, primaryAxisSizing, counterAxisSizing } = convertStackSizing(layer)
  if (layoutMode !== 'HORIZONTAL' && layoutMode !== 'VERTICAL') {
    return NO_AXES
  }
  const [width, height] =
    layoutMode === 'HORIZONTAL'
      ? [primaryAxisSizing, counterAxisSizing]
      : [counterAxisSizing, primaryAxisSizing]
  return { x: width === 'HUG', y: height === 'HUG' }
}

function filledAxes(layer: NodeChange, direction: NodeChange['stackMode']): Axes {
  if (
    layer.stackPositioning === 'ABSOLUTE' ||
    (direction !== 'HORIZONTAL' && direction !== 'VERTICAL')
  ) {
    return NO_AXES
  }
  const grows = (layer.stackChildPrimaryGrow ?? 0) > 0
  const stretches = layer.stackChildAlignSelf === 'STRETCH'
  return direction === 'HORIZONTAL' ? { x: grows, y: stretches } : { x: stretches, y: grows }
}

/**
 * Size a swapped layer once its owners' claims are in: on an axis it hugs, does not fill in its
 * parent, binds to no variable of its own and keeps no size an owner saved, it takes its
 * replacement's size, as Figma lays it out; its own layers follow by their constraints.
 */
function fitSwappedLayer(fit: SwappedFit, parent: InstanceOccurrence | undefined): void {
  const { occurrence, replacementSize, ownBound, laidOutAt, childrenAt } = fit
  const props = occurrence.properties
  const current = props.size ?? laidOutAt
  const hugged = huggedAxes(props)
  const filled = filledAxes(props, parent?.properties.stackMode)
  const takes = (axis: 'x' | 'y', field: string) =>
    hugged[axis] && !filled[axis] && !ownBound.has(field) && current[axis] === laidOutAt[axis]
  const size = {
    x: takes('x', VARIABLE_BINDING_FIELDS.width) ? replacementSize.x : current.x,
    y: takes('y', VARIABLE_BINDING_FIELDS.height) ? replacementSize.y : current.y
  }
  resizeFreeformOccurrence(occurrence, childrenAt, size)
  props.size = size
}

/**
 * Run a step that resizes layers by their constraints, and follow it for the waiting fits it
 * reaches: a layer it resizes has its own layers resized with it, while the size an owner left
 * it is what the fit compares.
 */
function followResize(fits: readonly SwappedFit[], step: () => void): void {
  const before = fits.map(({ occurrence }) => occurrence.properties.size)
  step()
  fits.forEach((fit, at) => {
    const from = before[at]
    const to = fit.occurrence.properties.size
    if (!from || !to || (from.x === to.x && from.y === to.y)) return
    fit.childrenAt = {
      x: from.x > 0 ? (fit.childrenAt.x * to.x) / from.x : fit.childrenAt.x,
      y: from.y > 0 ? (fit.childrenAt.y * to.y) / from.y : fit.childrenAt.y
    }
  })
}

function scaled({ x, y }: Vector, factor: number): Vector {
  return { x: x * factor, y: y * factor }
}

function parentsWithin(root: InstanceOccurrence): Map<InstanceOccurrence, InstanceOccurrence> {
  const parents = new Map<InstanceOccurrence, InstanceOccurrence>()
  for (const node of occurrences(root)) {
    for (const child of node.children) parents.set(child, node)
  }
  return parents
}

/** For each fit, the queued fits of the layers below its own. */
function fitsBelow(
  parents: ReadonlyMap<InstanceOccurrence, InstanceOccurrence>,
  holders: readonly SwappedFit[],
  queued: readonly SwappedFit[]
): Map<SwappedFit, SwappedFit[]> {
  const fitOf = new Map(holders.map((fit) => [fit.occurrence, fit]))
  const below = new Map<SwappedFit, SwappedFit[]>()
  for (const fit of queued) {
    for (let up = parents.get(fit.occurrence); up; up = parents.get(up)) {
      const holder = fitOf.get(up)
      if (!holder) continue
      const list = below.get(holder)
      if (list) list.push(fit)
      else below.set(holder, [fit])
    }
  }
  return below
}

/**
 * The swapped layers waiting for the owner that chose their replacement, in the order their
 * occurrences finished. Those an expansion's subtree queued are the ones after its mark, so an
 * owner only reads the layers below it.
 */
export function createFitQueue() {
  const waiting: SwappedFit[] = []
  const queuedSince = (mark: number) => waiting.slice(mark)
  return {
    /** Where the layers queued by the subtree an expansion starts will begin. */
    mark: (): number => waiting.length,
    /** Queue a layer's fit; a read's root fits now, since no owner above it is read. */
    wait(fit: SwappedFit): void {
      if (fit.ownerRank < 0) fitSwappedLayer(fit, undefined)
      else waiting.push(fit)
    },
    /** Fit the queued layers that wait for `owner`, following each fit for those still waiting. */
    fit(owner: InstanceOccurrence, rank: number, mark: number): void {
      const queued = queuedSince(mark)
      const due = queued.filter(({ ownerRank }) => ownerRank >= rank)
      if (!due.length) return
      const still = queued.filter(({ ownerRank }) => ownerRank < rank)
      waiting.length = mark
      for (const fit of still) waiting.push(fit)
      const parents = parentsWithin(owner)
      const below = fitsBelow(parents, due, queued)
      // Outer layers first: a fit resizes the layers below it, whose own fits then start there.
      for (const fit of due.reverse()) {
        followResize(below.get(fit) ?? [], () => fitSwappedLayer(fit, parents.get(fit.occurrence)))
      }
    },
    /**
     * Run `owner`'s uniform scale, which scales the layers it queued and what each fit compares,
     * except for the layers the step returns: those it leaves at the size they have.
     */
    scale(mark: number, factor: number, step: () => ReadonlySet<InstanceOccurrence>): void {
      const unscaled = step()
      if (factor === 1) return
      for (const fit of queuedSince(mark)) {
        if (unscaled.has(fit.occurrence)) continue
        fit.replacementSize = scaled(fit.replacementSize, factor)
        fit.laidOutAt = scaled(fit.laidOutAt, factor)
        fit.childrenAt = scaled(fit.childrenAt, factor)
      }
    },
    /** Run `owner`'s resize by constraints over the layers it queued. */
    resize(mark: number, step: () => void): void {
      followResize(queuedSince(mark), step)
    }
  }
}
