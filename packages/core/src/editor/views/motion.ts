import { clamp, isEqual, pick } from 'es-toolkit'

import type { Easing, SceneNode } from '@open-pencil/scene-graph'
import {
  AT_PLAYHEAD,
  keyableAddress,
  keyableTrackValue,
  keyableValueAt,
  keyField,
  keyframeIndexAt,
  keyframeTimeBefore,
  motionTimeline,
  removeKeyframe,
  type KeyableField
} from '@open-pencil/scene-graph/motion'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { easingPreset } from '@open-pencil/scene-graph/variables'

import { nextFrame } from '#core/editor/next-frame'
import type { EditorContext, MotionPlayhead } from '#core/editor/types'
import { motionAtPlayhead, type HeldMotion, type MotionView } from '#core/geometry/motion'

/** What a resize or a turn changes on a layer without children, put back once it is keyed. */
const HELD_FIELDS = [
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'vectorNetwork',
  'fillGeometry',
  'strokeGeometry',
  'textAutoResize'
] as const satisfies readonly (keyof SceneNode)[]

/** Seconds on a clock that only moves forwards. */
function seconds(): number {
  return performance.now() / 1000
}

/**
 * The Motion timeline's playhead: where it stands on a frame's timeline, which the canvas draws,
 * and Play, which runs it on from there, starting over at the end when the timeline loops.
 */
export function createMotionActions(
  ctx: EditorContext,
  updateNodeWithUndo: (id: string, changes: Partial<SceneNode>, label?: string) => void
) {
  let cancel: (() => void) | null = null

  /** The layers held on `frameId`'s timeline, which a moving playhead keeps holding. */
  function heldOn(frameId: string): Pick<MotionPlayhead, 'held'> {
    const playhead = ctx.state.motionPlayhead
    return playhead?.frameId === frameId && playhead.held ? { held: playhead.held } : {}
  }

  function stopFrames(): void {
    cancel?.()
    cancel = null
  }

  /** Puts the playhead of `frameId`'s timeline at `time`, stopping it if it played. */
  function setMotionPlayhead(frameId: string, time: number): void {
    stopFrames()
    const frame = ctx.graph.getNode(frameId)
    const duration = frame ? motionTimeline(frame).duration : 0
    ctx.state.motionPlayhead = {
      ...heldOn(frameId),
      frameId,
      time: clamp(time, 0, duration),
      playing: false
    }
    ctx.requestRepaint()
  }

  /** Plays `frameId`'s timeline from where its playhead stands. */
  function playMotion(frameId: string): void {
    stopFrames()
    const frame = ctx.graph.getNode(frameId)
    if (!frame) return
    const timeline = motionTimeline(frame)
    const from = ctx.state.motionPlayhead?.frameId === frameId ? ctx.state.motionPlayhead.time : 0
    const start = seconds() - (from >= timeline.duration ? 0 : from)
    const frameStep = () => {
      const elapsed = seconds() - start
      const ended = !timeline.loop && elapsed >= timeline.duration
      const time = timeline.loop
        ? elapsed % timeline.duration
        : Math.min(elapsed, timeline.duration)
      // A layer held for a resize or turn begun while the timeline plays stays held.
      ctx.state.motionPlayhead = { ...heldOn(frameId), frameId, time, playing: !ended }
      ctx.requestRepaint()
      cancel = ended ? null : nextFrame(frameStep)
    }
    frameStep()
  }

  /** Stops the timeline where it is. */
  function pauseMotion(): void {
    stopFrames()
    const playhead = ctx.state.motionPlayhead
    if (playhead?.playing) ctx.state.motionPlayhead = { ...playhead, playing: false }
  }

  /** Leaves the timeline: the canvas draws layers as they rest. */
  function clearMotionPlayhead(): void {
    stopFrames()
    if (!ctx.state.motionPlayhead) return
    ctx.state.motionPlayhead = null
    ctx.requestRepaint()
  }

  /** Where keys go: the playhead, or the start while there is none. */
  const keyTime = () => ctx.state.motionPlayhead?.time ?? 0

  /**
   * Keys a layer's field to `shown` at the playhead, as an edit in Figma's Motion panel does: the
   * keyframe there takes it, or one is added; a field keyed for the first time moves to it from
   * its old value at the layer's keyframe before, or from the start.
   */
  function keyLayerField(
    nodeId: string,
    field: KeyableField,
    shown: number,
    easing?: Easing
  ): void {
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const time = keyTime()
    const { address, operation, value } = keyableTrackValue(node, field, shown, time)
    const shownNow = keyableValueAt(node, field, time, ctx.graph)
    const before = keyableTrackValue(node, field, shownNow, time)
    const track = keyField({
      track: node.keyframeTracks[address],
      operation,
      time,
      value,
      from: before.value,
      start: keyframeTimeBefore(node, time, AT_PLAYHEAD),
      tolerance: AT_PLAYHEAD,
      easing
    })
    updateNodeWithUndo(
      nodeId,
      { keyframeTracks: { ...node.keyframeTracks, [address]: track } },
      'Keyframe'
    )
  }

  /** Takes away a field's keyframe at the playhead, or keys the field where it stands. */
  function toggleLayerKeyframe(nodeId: string, field: KeyableField): void {
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const address = keyableAddress(field)
    const track = Object.hasOwn(node.keyframeTracks, address)
      ? node.keyframeTracks[address]
      : undefined
    const time = keyTime()
    const index = track ? keyframeIndexAt(track.keyframes, time) : -1
    if (!track || index === -1) {
      keyLayerField(nodeId, field, keyableValueAt(node, field, time, ctx.graph))
      return
    }
    const { [address]: _removed, ...others } = node.keyframeTracks
    const remaining = removeKeyframe(track, index)
    updateNodeWithUndo(
      nodeId,
      { keyframeTracks: remaining ? { ...others, [address]: remaining } : others },
      'Keyframe'
    )
  }

  /** Whether `nodeId` sits inside the frame whose timeline the playhead is on. */
  function onTimeline(nodeId: string): boolean {
    const frameId = ctx.state.motionPlayhead?.frameId
    const parentId = ctx.graph.getNode(nodeId)?.parentId
    // From the parent up, so the frame is not on its own timeline; bounded against bad data.
    return Boolean(frameId && parentId && ctx.graph.isDescendant(parentId, frameId))
  }

  /**
   * Keys a move on the canvas at the playhead, as a drag in Figma's Motion mode does: each layer's
   * own position stays, and the axes it moved along key a move to where it was dropped, eased
   * linearly. False, keying nothing, while no timeline is open or a layer is not on it.
   */
  function keyLayerMove(moves: ReadonlyMap<string, Vector>): boolean {
    if (moves.size === 0 || ![...moves.keys()].every(onTimeline)) return false
    const time = keyTime()
    const linear = easingPreset('LINEAR')
    ctx.undo.runBatch('Keyframe', () => {
      for (const [id, { x, y }] of moves) {
        const node = ctx.graph.getNode(id)
        if (!node) continue
        if (x !== 0) keyLayerField(id, 'x', keyableValueAt(node, 'x', time, ctx.graph) + x, linear)
        if (y !== 0) keyLayerField(id, 'y', keyableValueAt(node, 'y', time, ctx.graph) + y, linear)
      }
    })
    return true
  }

  /** Where the open timeline draws its layers now; undefined while none is open. */
  function motionView(): MotionView | undefined {
    const playhead = ctx.state.motionPlayhead
    return playhead
      ? motionAtPlayhead(ctx.graph, { ...playhead, sceneVersion: ctx.state.sceneVersion })
      : undefined
  }

  /**
   * Holds a layer's motion while it is resized or turned in Motion, so the edit works on its own
   * fields and draws them moved by what the timeline moved it by. Only a layer without children
   * on the open timeline is held: a container's edit reaches its children too. False otherwise.
   */
  function holdLayerMotion(nodeId: string, grip: Vector = { x: 0.5, y: 0.5 }): boolean {
    const playhead = ctx.state.motionPlayhead
    const node = ctx.graph.getNode(nodeId)
    if (!playhead || !node || node.childIds.length > 0 || !onTimeline(nodeId)) return false
    const animated = motionView()?.get(nodeId)
    const hold: HeldMotion = {
      base: structuredClone(pick(node, HELD_FIELDS)),
      fields: animated?.fields ?? {},
      transform: animated?.transform ?? { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
      grip
    }
    ctx.state.motionPlayhead = { ...playhead, held: { ...playhead.held, [nodeId]: hold } }
    return true
  }

  /** Lets a held layer move with its timeline again, its edit put back or dropped. */
  function releaseLayerMotion(nodeId: string): void {
    const playhead = ctx.state.motionPlayhead
    if (!playhead?.held || !Object.hasOwn(playhead.held, nodeId)) return
    const { [nodeId]: _released, ...held } = playhead.held
    ctx.state.motionPlayhead = { ...playhead, held }
    ctx.requestRepaint()
  }

  /**
   * Commits a held layer's resize or turn as keys at the playhead, as one undo step: `commit`
   * records the edit as it would outside Motion, the layer's own fields go back to where they
   * were, and the size, place and turn it was drawn at key the fields that changed.
   */
  function keyHeldMotion(nodeId: string, label: string, commit: () => void): void {
    const hold = ctx.state.motionPlayhead?.held?.[nodeId]
    if (!hold) {
      commit()
      return
    }
    ctx.undo.runBatch(label, () => {
      commit()
      releaseLayerMotion(nodeId)
      const edited = ctx.graph.getNode(nodeId)
      if (!edited) return
      const drawnAs = (field: 'x' | 'y' | 'width' | 'height' | 'rotation') => {
        const own = edited[field]
        if (field === 'x') return own + hold.transform.x
        if (field === 'y') return own + hold.transform.y
        if (field === 'rotation') return own + hold.transform.rotation
        const was = hold.fields[field]
        const base = hold.base[field]
        return typeof was === 'number' && typeof base === 'number' ? own + was - base : own
      }
      const keyed = (['x', 'y', 'width', 'height', 'rotation'] as const).map((field) => ({
        field,
        to: drawnAs(field),
        changed: edited[field] !== hold.base[field]
      }))
      const restored = Object.fromEntries(
        Object.entries(hold.base).filter(
          ([key, value]) => !isEqual(edited[key as keyof SceneNode], value)
        )
      ) as Partial<SceneNode>
      updateNodeWithUndo(nodeId, restored, label)
      for (const { field, to, changed } of keyed) if (changed) keyLayerField(nodeId, field, to)
    })
  }

  ctx.onEditorEvent('graph:replaced', clearMotionPlayhead)

  return {
    setMotionPlayhead,
    playMotion,
    pauseMotion,
    clearMotionPlayhead,
    keyLayerField,
    keyLayerMove,
    motionView,
    holdLayerMotion,
    releaseLayerMotion,
    keyHeldMotion,
    toggleLayerKeyframe
  }
}
