import { shaderEffectLabel } from '@open-pencil/core/shaders'
import type { Fill, Variable } from '@open-pencil/scene-graph'
import { colorToHexRaw } from '@open-pencil/scene-graph/color'
import type { LottiePaint } from '@open-pencil/scene-graph/lottie'
import type { MeshPaint } from '@open-pencil/scene-graph/mesh'
import type { ShaderPaint } from '@open-pencil/scene-graph/shaders'

export function fillLabel(
  fill: Fill,
  boundVariable?: Variable,
  shader?: ShaderPaint | null,
  mesh?: MeshPaint | null,
  lottie?: LottiePaint | null
): string {
  if (boundVariable) return boundVariable.name
  // A shader is named by its effects, top first, as its picker lists them.
  if (shader)
    return shader.preset.components
      .map((component) => shaderEffectLabel(component.type))
      .reverse()
      .join(', ')
  // A mesh is named by its grid, as a gradient is by its type.
  if (mesh) return `MESH ${mesh.mesh.columns}×${mesh.mesh.rows}`
  // A Lottie animation's paint is the image of its first frame; it plays in that image's place.
  if (lottie) return 'LOTTIE'
  if (fill.type === 'SOLID') return colorToHexRaw(fill.color)
  if (fill.type.startsWith('GRADIENT')) return fill.type.replace('GRADIENT_', '')
  return fill.type
}
