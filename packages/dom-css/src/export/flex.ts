import type { SceneNode } from '@open-pencil/scene-graph'

/** Main-axis distribution of a container's children as CSS `justify-content`. */
export function justifyContentToCSS(value: SceneNode['primaryAxisAlign']): string | undefined {
  if (value === 'CENTER') return 'center'
  if (value === 'MAX') return 'flex-end'
  if (value === 'SPACE_BETWEEN') return 'space-between'
  return undefined
}

/**
 * Cross-axis alignment of a container's children, or of one child. Auto layout starts children
 * at the start while flexbox stretches them, so start is written out: a child that hugs its
 * content keeps its own size.
 */
export function alignToCSS(
  value: SceneNode['counterAxisAlign'] | SceneNode['layoutAlignSelf']
): string | undefined {
  if (value === 'MIN') return 'flex-start'
  if (value === 'CENTER') return 'center'
  if (value === 'MAX') return 'flex-end'
  if (value === 'STRETCH') return 'stretch'
  if (value === 'BASELINE') return 'baseline'
  return undefined
}
