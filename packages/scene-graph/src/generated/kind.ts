import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'

/**
 * What the editor and file formats need to know about one type of generated frame, so they ask
 * the type rather than test for it. Each type defines one in its own module.
 */
export interface GeneratedFrameKind {
  /** Whether the frame still has its template's layers; one that lost them is a plain frame. */
  complete(graph: SceneGraph, frame: SceneNode): boolean
  /**
   * The text a user types into in place: on double-click or Enter, and as a script's `text`. A
   * frame with several texts, such as a spec's blocks, gives the one holding `sublayer`, the
   * sublayer a double-click landed on, and its first without one.
   */
  text(graph: SceneGraph, frame: SceneNode, sublayer?: SceneNode): SceneNode | undefined
  /**
   * Whether `child`, one of the frame's own children, is a layer of its own rather than one the
   * frame draws: selected, drilled into, and edited as anywhere else, as a spec's instance is.
   */
  embeds?(child: SceneNode): boolean
  /**
   * Whether the layers the frame draws are selected, listed, and read as any layer is, while none
   * of them changes: what a code component rendered is looked at, and changed in its source.
   */
  inspects?: boolean
  /** Whether the frame turns; FigJam keeps sticky notes upright. */
  rotates: boolean
  /** Whether the frame's resize handles and W and H fields resize it freely. */
  resizes: boolean
  /** Whether it takes its name from its text until the user names it, as a sticky note does. */
  namedByText: boolean
  /**
   * What a double-click into its text selects: all of it, as FigJam selects a note's body, or
   * a caret where the click landed, as in a document.
   */
  textSelection: 'all' | 'caret'
  /**
   * What a width or height set on `frame` from outside layout also sets on it, such as the height
   * a shape with text was given, which layout grows it from.
   */
  sized?(changes: Partial<SceneNode>, frame: SceneNode): Partial<SceneNode>
}
