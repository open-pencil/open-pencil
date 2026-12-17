import type { Editor } from '@open-pencil/core'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import {
  readShaderPaints,
  shaderOfPaint,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'

/** A shader image painted on a page, with the layers that paint it. */
export interface PageShader {
  preset: ShaderPreset
  nodeIds: Set<string>
  /** Where the layers that paint it are, on the page. */
  bounds: Rect[]
}

/** What a player keeps of a preset to tell whether the shader it plays changed. */
export function presetKey(preset: ShaderPreset): string {
  return JSON.stringify(preset)
}

/** Each image a shader paint under any of `rootIds` shows, with its preset and the layers painting it. */
export function shadersUnder(editor: Editor, rootIds: readonly string[]): Map<string, PageShader> {
  const found = new Map<string, PageShader>()
  for (const node of editor.graph.getAllNodes()) {
    if (readShaderPaints(node).length === 0) continue
    if (!rootIds.some((id) => id === node.id || editor.graph.isDescendant(node.id, id))) continue
    for (const paint of [...node.fills, ...node.strokes]) {
      const shader = shaderOfPaint(node, paint)
      if (!shader || !paint.visible) continue
      const entry = found.get(shader.image) ?? {
        preset: shader.preset,
        nodeIds: new Set<string>(),
        bounds: []
      }
      entry.nodeIds.add(node.id)
      entry.bounds.push(editor.graph.getAbsoluteBounds(node.id))
      found.set(shader.image, entry)
    }
  }
  return found
}
