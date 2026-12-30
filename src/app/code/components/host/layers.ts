import type { SceneGraph } from '@open-pencil/scene-graph'

import type { ComponentSnapshot } from '@/app/code/components/host/schema'
import { loadHTMLImporter } from '@/app/document/io/importer'
import { appliesFontTracking, genericFontFamily } from '@/app/editor/fonts'

/**
 * The layers of what a component rendered, laid out as the browser lays its markup out. The
 * markup is measured in the importer's own frame, which runs no script.
 */
export async function componentLayers(
  snapshot: ComponentSnapshot,
  name: string
): Promise<SceneGraph> {
  const { browserHTMLToDesignDocument, sceneGraphFromStyledHTML } = await loadHTMLImporter()
  const styled = await browserHTMLToDesignDocument(snapshot.html, {
    cssText: snapshot.css,
    compute: { layout: true }
  })
  return sceneGraphFromStyledHTML(styled, {
    pageName: name,
    genericFamily: genericFontFamily,
    fontTracking: appliesFontTracking
  })
}
