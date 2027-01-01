import type { SceneNode } from '../types'

/** The layers Figma's typings give a 3D transform; sections, sets, and FigJam's own have none. */
const TURNING_TYPES: ReadonlySet<SceneNode['type']> = new Set([
  'FRAME',
  'GROUP',
  'COMPONENT',
  'INSTANCE',
  'BOOLEAN_OPERATION',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'ELLIPSE',
  'POLYGON',
  'STAR',
  'LINE',
  'VECTOR',
  'TEXT',
  'SHAPE_WITH_TEXT',
  'SLIDE'
] satisfies SceneNode['type'][])

/** The layers that give the ones in them a space to turn in. */
const SCENE_TYPES: ReadonlySet<SceneNode['type']> = new Set(['FRAME', 'COMPONENT', 'INSTANCE'])

/** Whether a layer can have a 3D transform. */
export const takesTransform3d = (node: Pick<SceneNode, 'type'>) => TURNING_TYPES.has(node.type)

/** Whether a layer can set the perspective its layers are seen in. */
export const takesScene3d = (node: Pick<SceneNode, 'type'>) => SCENE_TYPES.has(node.type)
