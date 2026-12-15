import type { ComponentSnapshot } from '@open-pencil/code-components/schema'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { loadHTMLImporter } from '@/app/document/io/importer'
import { appliesFontTracking, genericFontFamily } from '@/app/editor/fonts'

/**
 * The layers of what a component rendered, placed as the frame it ran in laid its elements out:
 * the frame read their styles and boxes, and no second document lays the markup out again.
 */
export async function componentLayers(
  snapshot: ComponentSnapshot,
  name: string
): Promise<SceneGraph> {
  const { sceneGraphFromStyledHTML } = await loadHTMLImporter()
  return sceneGraphFromStyledHTML(snapshot, {
    pageName: name,
    genericFamily: genericFontFamily,
    fontTracking: appliesFontTracking
  })
}
