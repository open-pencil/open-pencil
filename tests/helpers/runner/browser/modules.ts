/// <reference types="vite/client" />
/**
 * The modules browser specs load inside the page, which the browser tests' build (`--mode e2e`,
 * `vite/e2e.ts`) bundles with the editor, so a spec gets the editor's own instances: the font
 * manager it runs, the theme it applies. A spec loads one with `pageModule` (`./handle.ts`), by its
 * path from the repository root or a package name below; a module missing here fails by name.
 */
const SOURCES = import.meta.glob([
  '/packages/core/src/geometry/gradient.ts',
  '/packages/core/src/text/font/manager.ts',
  '/packages/core/src/text/index.ts',
  '/packages/core/src/text/resolver/index.ts',
  '/packages/dom-css/src/runtime/browser.ts',
  '/src/app/ai/chat/document.ts',
  '/src/app/ai/chat/history/idb.ts',
  '/src/app/ai/chat/metadata.ts',
  '/src/app/ai/models/index.ts',
  '/src/app/ai/transports/tool-loop.ts',
  '/src/app/automation/bridge/server.ts',
  '/src/app/cloud/community/tour.ts',
  '/src/app/code/sandbox/evaluate.ts',
  '/src/app/demo/document.ts',
  '/src/app/document/io/url/render/page.ts',
  '/src/app/document/recovery/idb.ts',
  '/src/app/editor/fonts/index.ts',
  '/src/app/recent-files/thumbnails.ts',
  '/src/app/settings/credentials/app.ts',
  '/src/app/settings/dialog.ts',
  '/src/app/settings/preferences/apply.ts',
  '/src/app/shell/commands/focused.ts',
  '/src/app/shell/theme.ts',
  '/src/app/storage/local-store/idb.ts',
  '/src/app/tabs/index.ts',
  '/src/components/chat/ChatMarkdown.vue',
  '/src/components/ui/button/IconButton.vue',
  '/src/components/ui/select/AppSelect.vue',
  '/tests/helpers/canvas/auto-layout-values/scene.ts',
  '/tests/helpers/canvas/blend/scene.ts',
  '/tests/helpers/canvas/boolean/scene.ts',
  '/tests/helpers/canvas/bound-size/scene.ts',
  '/tests/helpers/canvas/cached-cover/scene.ts',
  '/tests/helpers/canvas/click-depth/scene.ts',
  '/tests/helpers/canvas/coincident-edges/scene.ts',
  '/tests/helpers/canvas/color-space/scene.ts',
  '/tests/helpers/canvas/component-sets/scene.ts',
  '/tests/helpers/canvas/constraint-indicators/scene.ts',
  '/tests/helpers/canvas/corners/containers.ts',
  '/tests/helpers/canvas/corners/scene.ts',
  '/tests/helpers/canvas/dither/scene.ts',
  '/tests/helpers/canvas/effects/scene.ts',
  '/tests/helpers/canvas/export-preview/scene.ts',
  '/tests/helpers/canvas/frame-header/scene.ts',
  '/tests/helpers/canvas/figma-shader-paints/scene.ts',
  '/tests/helpers/canvas/gradient/scene.ts',
  '/tests/helpers/canvas/image-adjustments/scene.ts',
  '/tests/helpers/canvas/image-crop/scene.ts',
  '/tests/helpers/canvas/image-previews/scene.ts',
  '/tests/helpers/canvas/image-upscale/scene.ts',
  '/tests/helpers/canvas/instance-sizing.ts',
  '/tests/helpers/canvas/interactions/scene.ts',
  '/tests/helpers/canvas/junction-miters/scene.ts',
  '/tests/helpers/canvas/large-group/scene.ts',
  '/tests/helpers/canvas/layer-bounds/scene.ts',
  '/tests/helpers/canvas/layer-modes/scene.ts',
  '/tests/helpers/canvas/layout-grids/scene.ts',
  '/tests/helpers/canvas/marquee/scene.ts',
  '/tests/helpers/canvas/masks/scene.ts',
  '/tests/helpers/canvas/mesh/scene.ts',
  '/tests/helpers/canvas/minimap/scene.ts',
  '/tests/helpers/canvas/mixed-selection/scene.ts',
  '/tests/helpers/canvas/motion/scene.ts',
  '/tests/helpers/canvas/nested-selection/scene.ts',
  '/tests/helpers/canvas/panel-decimals/scene.ts',
  '/tests/helpers/canvas/path-instance/scene.ts',
  '/tests/helpers/canvas/patterns/scene.ts',
  '/tests/helpers/canvas/pixel-grid/scene.ts',
  '/tests/helpers/canvas/preview-layout/scene.ts',
  '/tests/helpers/canvas/range-fills/scene.ts',
  '/tests/helpers/canvas/saved-glyph-layer/scene.ts',
  '/tests/helpers/canvas/section-clicks/scene.ts',
  '/tests/helpers/canvas/shader-effects/scene.ts',
  '/tests/helpers/canvas/skew/scene.ts',
  '/tests/helpers/canvas/stacking/scene.ts',
  '/tests/helpers/canvas/strokes/end-caps.ts',
  '/tests/helpers/canvas/strokes/one-sided.ts',
  '/tests/helpers/canvas/strokes/scene.ts',
  '/tests/helpers/canvas/text-auto-width/scene.ts',
  '/tests/helpers/canvas/text-decoration/scene.ts',
  '/tests/helpers/canvas/text-direction/scene.ts',
  '/tests/helpers/canvas/text-selection/scene.ts',
  '/tests/helpers/canvas/text-stroke-sides/scene.ts',
  '/tests/helpers/canvas/tiled-edits/scene.ts',
  '/tests/helpers/canvas/vector-edit/scene.ts',
  '/tests/helpers/canvas/zoom-tool/scene.ts',
  '/tests/helpers/chat/render-stream/browser.ts',
  '/tests/helpers/collab/agent/browser.ts',
  '/tests/helpers/components/assets/scene.ts',
  '/tests/helpers/export/reload-scene.ts',
  '/tests/helpers/find/scene.ts',
  '/tests/helpers/libraries/browser/scene.ts'
])

const PACKAGES: Record<string, () => Promise<unknown>> = {
  vue: () => import('vue'),
  '@open-pencil/core/io/formats/html/layers': () =>
    import('@open-pencil/core/io/formats/html/layers'),
  '@open-pencil/dom-css/browser': () => import('@open-pencil/dom-css/browser'),
  '@open-pencil/dom-css/export': () => import('@open-pencil/dom-css/export'),
  '@open-pencil/fig/node-change': () => import('@open-pencil/fig/node-change'),
  '@open-pencil/scene-graph': () => import('@open-pencil/scene-graph')
}

const api = (window.openPencil ??= {})
;(api.test ??= {}).modules = (path) => {
  const load = SOURCES[path] ?? PACKAGES[path]
  if (!load) {
    throw new Error(
      `${path} is not a browser test module; list it in tests/helpers/runner/browser/modules.ts`
    )
  }
  return load()
}
