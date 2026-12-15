import path from 'node:path'

import { multiWordComponentNames, uniqueComponentNames } from './component-names.ts'
import { noCrossPackageReexportShims } from './cross-package-reexport-shims.ts'
import {
  noDynamicTailwindStateClasses,
  noVueTemplateUIHooksOrSVG
} from './dynamic-tailwind-classes.ts'
import { sdkOnlyImportsInEmbed } from './embed.ts'
import { noGraphBuildersInFrontEnds } from './graph-builders.ts'
import { noNativeTitleAttributesInVue } from './native-titles.ts'
import {
  collectFolders,
  createFileRule,
  createImportRule,
  createTextRule,
  filePrefix,
  FILE_PREFIX_GROUP_ALLOWLIST,
  fileStem,
  PACKAGE_ALIASES,
  PACKAGE_ALIAS_OWNERS,
  relativePath,
  ROOT_MARKDOWN_ALLOWLIST,
  type Diagnostic,
  TEXT_EXTENSIONS,
  type Rule
} from './support.ts'

/**
 * The longest sibling folder a file's name starts with, as `folder-` or, for a plural folder, its
 * singular: `cloud-portal-settings.ts` belongs in `cloud-portal/` even beside `cloud/`.
 */
function domainFolderFor(stem: string, folders: Set<string>) {
  let best: { folder: string; prefix: string } | undefined
  for (const folder of folders) {
    for (const prefix of folder.endsWith('s') ? [folder, folder.slice(0, -1)] : [folder]) {
      if (!stem.startsWith(`${prefix}-`)) continue
      if (!best || prefix.length > best.prefix.length) best = { folder, prefix }
    }
  }
  return best
}

const preferDomainFoldersOverFilenamePrefixes: Rule = {
  name: 'open-pencil/prefer-domain-folders-over-filename-prefixes',
  check(root) {
    const diagnostics: Diagnostic[] = []
    for (const folder of collectFolders(root)) {
      const folderRel = relativePath(root.path, folder.path)
      const children = folder.children ?? []
      // A folder names a domain its prefixed sibling files belong in, but is not one of them:
      // `cloud-portal/` beside `cloud/` is a domain of its own already.
      const folders = new Set(
        children
          .filter((child) => child.type === 'folder')
          .map((child) => path.basename(child.path))
      )
      const groups = new Map<string, string[]>()
      const misplaced = new Map<string, string>()
      const names = new Set<string>()
      for (const child of children) {
        if (child.type === 'folder' || !TEXT_EXTENSIONS.has(path.extname(child.path))) continue
        const stem = fileStem(child.path)
        names.add(stem)
        const prefix = filePrefix(child.path)
        if (!prefix || FILE_PREFIX_GROUP_ALLOWLIST.has(`${folderRel}::${prefix}`)) continue
        // `variants/` beside `variant-set.ts` already is the domain folder the file belongs in.
        const domain = domainFolderFor(stem, folders)
        if (domain) {
          misplaced.set(domain.prefix, domain.folder)
          continue
        }
        const files = groups.get(prefix) ?? []
        files.push(child.path)
        groups.set(prefix, files)
      }
      for (const [prefix, folderName] of misplaced) {
        diagnostics.push({
          message: `Move the ${prefix}-* files into the ${folderName}/ folder beside them.`,
          location: { path: folder.path }
        })
      }
      for (const [prefix, files] of groups) {
        // `email.ts` beside `email-runtime.ts` is a domain as much as three `email-*` files are, and
        // so is `handles.ts` beside `handle-actions.ts`: a plural names the same domain.
        const fileName = [prefix, `${prefix}s`].find((name) => names.has(name))
        if (files.length < 3 && !fileName) continue
        diagnostics.push({
          message: fileName
            ? `Make ${prefix}/ a domain folder for ${fileName} and the ${prefix}-* files beside it.`
            : `Group the sibling ${prefix}-* files in a ${prefix}/ domain folder.`,
          location: { path: folder.path }
        })
      }
    }
    return { diagnostics }
  }
}

const scriptsAreEntrypointShims = createTextRule(
  'open-pencil/scripts-are-entrypoint-shims',
  (sourceRel, content) => {
    if (!sourceRel.startsWith('scripts/')) return []
    if (/^#!\/usr\/bin\/env bun\s+import ['"]\.\.\/tools\/[^'"]+['"]\s*;?$/u.test(content.trim()))
      return []
    return [
      {
        message: 'Root scripts must be tiny shims. Move implementation logic into tools/<domain>/.'
      }
    ]
  }
)

const TOOL_ROLES = new Set(['checks', 'generate', 'release', 'ci', 'dev'])
const TOOL_LAYOUT_MESSAGE =
  'Tool files must live under tools/<role>/<domain>/src/**, tests/**/*.test.ts, or tests/helpers/**.'

const strictToolsLayout = createFileRule('open-pencil/strict-tools-layout', (sourceRel) => {
  if (!sourceRel.startsWith('tools/') || !TEXT_EXTENSIONS.has(path.extname(sourceRel))) return null
  const [, role, domain, segment] = sourceRel.split('/')
  if (!TOOL_ROLES.has(role))
    return `Tool packages live under a role folder: ${[...TOOL_ROLES].join(', ')}.`
  if (!domain || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(domain))
    return 'Tool package folders must use kebab-case domain names.'
  if (segment === 'src') return null
  if (
    segment === 'tests' &&
    (sourceRel.endsWith('.test.ts') ||
      sourceRel.startsWith(`tools/${role}/${domain}/tests/helpers/`))
  )
    return null
  return TOOL_LAYOUT_MESSAGE
})

const strictTestFilePlacement = createFileRule(
  'open-pencil/strict-test-file-placement',
  (sourceRel) => {
    if (!sourceRel.startsWith('tests/')) return null
    if (!TEXT_EXTENSIONS.has(path.extname(sourceRel))) return null
    const name = path.basename(sourceRel)
    if (name.includes('.tmp.') || name.includes('.profile.')) {
      return 'Temporary/profile test files must not be committed. Move exploratory specs to scratch/ or delete them.'
    }
    if (sourceRel.startsWith('tests/e2e/')) {
      if (sourceRel.endsWith('.spec.ts') || sourceRel.endsWith('/fixtures.ts')) return null
      return 'E2E tests must live under tests/e2e/** and use *.spec.ts.'
    }
    if (sourceRel.startsWith('tests/figma/')) {
      return sourceRel.endsWith('.spec.ts')
        ? null
        : 'Figma Playwright tests must live under tests/figma/** and use *.spec.ts.'
    }
    // Canonical unit-test homes from packages/docs/development/testing.md.
    if (sourceRel.startsWith('tests/app/') || sourceRel.startsWith('tests/integration/')) {
      return sourceRel.endsWith('.test.ts')
        ? null
        : 'App and integration unit tests must use *.test.ts under tests/app/** or tests/integration/**.'
    }
    if (sourceRel.startsWith('tests/helpers/')) return null
    return 'Tests must live under tests/e2e/** (*.spec.ts), tests/figma/**, tests/app/** or tests/integration/** (*.test.ts), or tests/helpers/**; package unit tests live under packages/<owner>/tests.'
  }
)

/** Where unit tests live (packages/docs/development/testing.md), as opposed to E2E specs. */
function isUnitTestPath(sourceRel: string) {
  return (
    sourceRel.startsWith('tests/app/') ||
    sourceRel.startsWith('tests/integration/') ||
    /^packages\/[^/]+\/tests\//.test(sourceRel)
  )
}

const noUnitAssertionsInE2E = createImportRule(
  'open-pencil/no-unit-assertions-in-e2e',
  (sourceRel, specifier, resolved) => {
    if (!sourceRel.startsWith('tests/e2e/')) return null
    if (specifier === 'bun:test' || (resolved && isUnitTestPath(resolved))) {
      return 'E2E tests must drive the UI and visible behavior. Put internal-state assertions in unit tests: packages/<owner>/tests or tests/app/**.'
    }
    return null
  }
)

const noE2EImportsInUnitTests = createImportRule(
  'open-pencil/no-e2e-imports-in-unit-tests',
  (sourceRel, _specifier, resolved) => {
    if (!isUnitTestPath(sourceRel)) return null
    if (resolved?.startsWith('tests/e2e/')) {
      return 'Unit tests must not import E2E tests or fixtures.'
    }
    return null
  }
)

const noRootMarkdownClutter = createFileRule(
  'open-pencil/no-root-markdown-clutter',
  (sourceRel) => {
    if (sourceRel.includes('/')) return null
    if (!sourceRel.endsWith('.md')) return null
    if (ROOT_MARKDOWN_ALLOWLIST.has(sourceRel)) return null
    return 'Do not add ad hoc root Markdown files. Put durable docs under packages/docs/** or update the root allowlist deliberately.'
  }
)

const noPrototypeOrGeneratedImports = createImportRule(
  'open-pencil/no-prototype-or-generated-imports',
  (sourceRel, _specifier, resolved) => {
    if (!resolved) return null
    if (resolved.startsWith('scratch/')) {
      return 'Committed code must not import scratch prototypes.'
    }
    if (resolved.startsWith('desktop/generated/')) {
      return 'Do not import generated desktop artifacts from TypeScript/app code.'
    }
    if (
      resolved.startsWith('packages/core/src/kiwi/schema-runtime/') &&
      resolved !== 'packages/core/src/kiwi/schema-runtime/index.ts' &&
      !sourceRel.startsWith('packages/core/src/kiwi/schema-runtime/')
    ) {
      return 'Do not import Kiwi schema runtime internals directly; use the supported Kiwi APIs.'
    }
    return null
  }
)

const noPropertyPanelImportsInCanvas = createImportRule(
  'open-pencil/no-property-panel-imports-in-canvas',
  (sourceRel, _specifier, resolved) => {
    const isCanvasSurface =
      sourceRel === 'src/components/EditorCanvas.vue' ||
      sourceRel.startsWith('src/app/editor/canvas/') ||
      sourceRel.startsWith('src/components/canvas/') ||
      sourceRel.startsWith('packages/vue/src/canvas/')

    if (isCanvasSurface && resolved?.startsWith('src/components/properties/')) {
      return 'Canvas/editor overlay code must not import property-panel internals. Extract app-neutral UI or keep concerns local.'
    }
    return null
  }
)

const noAppImportsInWorkspacePackages = createImportRule(
  'open-pencil/no-app-imports-in-workspace-packages',
  (sourceRel, specifier, resolved) => {
    const isWorkspacePackage = /^packages\/[^/]+\/src\//.test(sourceRel)
    if (isWorkspacePackage && (specifier.startsWith('@/') || resolved?.startsWith('src/'))) {
      return 'Workspace packages must not import app-layer src/ code.'
    }
    return null
  }
)

const noPackageInternalsInApp = createImportRule(
  'open-pencil/no-package-internals-in-app',
  (sourceRel, specifier, resolved) => {
    if (!sourceRel.startsWith('src/')) return null
    if (
      specifier in PACKAGE_ALIASES ||
      Object.keys(PACKAGE_ALIASES).some((alias) => specifier.startsWith(alias))
    ) {
      return 'App code must use package public exports such as @open-pencil/core or @open-pencil/vue, not package-local aliases.'
    }
    if (resolved?.startsWith('packages/')) {
      return 'App code must not import workspace package internals. Use package public exports instead.'
    }
    return null
  }
)

const noForeignPackageLocalAliases = createImportRule(
  'open-pencil/no-foreign-package-local-aliases',
  (sourceRel, specifier) => {
    if (sourceRel.startsWith('scripts/') || sourceRel.startsWith('tests/')) return null
    for (const [alias, owner] of Object.entries(PACKAGE_ALIAS_OWNERS)) {
      if (specifier.startsWith(alias) && !sourceRel.startsWith(owner)) {
        return `Package-local alias ${alias} can only be used inside ${owner}. Use a public package export across package boundaries.`
      }
    }
    return null
  }
)

const noAppImportsComponentsOrViews = createImportRule(
  'open-pencil/no-app-imports-components-or-views',
  (sourceRel, _specifier, resolved) => {
    if (!sourceRel.startsWith('src/app/')) return null
    const importsAppComponent =
      resolved?.startsWith('src/components/') && !resolved.startsWith('src/components/ui/')
    if (importsAppComponent || resolved?.startsWith('src/views/')) {
      return 'App service/domain code must not import app component or view layers. Pass data/actions through app-owned entrypoints instead.'
    }
    return null
  }
)

const noComponentsImportViews = createImportRule(
  'open-pencil/no-components-import-views',
  (sourceRel, _specifier, resolved) => {
    if (!sourceRel.startsWith('src/components/')) return null
    if (resolved?.startsWith('src/views/')) {
      return 'Components must not import views. Views assemble components, not the other way around.'
    }
    return null
  }
)

const noNonUIImportsInSharedUI = createImportRule(
  'open-pencil/no-non-ui-imports-in-shared-ui',
  (sourceRel, _specifier, resolved) => {
    if (!sourceRel.startsWith('src/components/ui/')) return null
    if (resolved?.startsWith('src/components/') && !resolved.startsWith('src/components/ui/')) {
      return 'Shared UI components must only import other shared UI modules from src/components/ui/**.'
    }
    return null
  }
)

// The editor's root, router, and the views its routes load together, the desktop Software Update and permission windows'
// page entries, a deck's presenter window's page entry, the Cloud portal's entry and router, and the metrics dashboard's and MCP document widget's entries.
const VIEW_ENTRYPOINTS = new Set([
  'src/App.vue',
  'src/main.ts',
  'src/router.ts',
  'src/views/editor.ts',
  'src/updater/main.ts',
  'src/permission/main.ts',
  'src/presenter/main.ts',
  'src/cloud/main.ts',
  'src/cloud/router.ts',
  'src/metrics/main.ts',
  'src/widget/main.ts'
])

const noViewsImportedOutsideEntry = createImportRule(
  'open-pencil/no-views-imported-outside-entry',
  (sourceRel, _specifier, resolved) => {
    if (!resolved?.startsWith('src/views/')) return null
    if (VIEW_ENTRYPOINTS.has(sourceRel)) return null
    return 'Views are top-level composition entrypoints and must not be imported by app services or reusable components.'
  }
)

// The Cloud portal and the MCP document widget are served by the Cloud server on their own, and the
// metrics dashboard by the feedback Worker; all reuse the app's UI, never the editor, so their builds stay small.
const CLOUD_PORTAL_SOURCES = [
  'src/cloud/',
  'src/views/cloud/',
  'src/app/cloud-portal/',
  'src/components/cloud-portal/',
  'src/theme/cloud-portal/',
  'src/metrics/',
  'src/views/metrics/',
  'src/app/metrics/',
  'src/components/metrics/',
  'src/theme/metrics/',
  'src/widget/',
  'src/views/widget/',
  'src/app/widget/'
]
const EDITOR_ONLY_MODULES = ['src/app/editor/', 'src/app/shell/']
// The read-only document viewer brings the editor with it, so these pages load it lazily, through
// `defineAsyncComponent(() => import(...))`, and never import it statically.
const LAZY_EDITOR_MODULES = ['src/components/document-viewer/', 'src/app/document-viewer/']

const noEditorImportsInCloudPortal = createImportRule(
  'open-pencil/no-editor-imports-in-cloud-portal',
  (sourceRel, specifier, resolved) => {
    if (!CLOUD_PORTAL_SOURCES.some((prefix) => sourceRel.startsWith(prefix))) return null
    const editorOnly =
      specifier.startsWith('@open-pencil/canvaskit') ||
      EDITOR_ONLY_MODULES.some((prefix) => resolved?.startsWith(prefix)) ||
      LAZY_EDITOR_MODULES.some((prefix) => resolved?.startsWith(prefix))
    if (!editorOnly) return null
    return 'The Cloud portal and the metrics dashboard must not import editor sessions, CanvasKit, or the app shell, so their standalone builds stay small; open the document viewer lazily with defineAsyncComponent.'
  }
)

// A theme is data: the component side wraps it with tv() once and derives its UI type from it.
const noTailwindVariantsInThemes = createImportRule(
  'open-pencil/no-tailwind-variants-in-themes',
  (sourceRel, specifier) => {
    if (!sourceRel.startsWith('src/theme/')) return null
    if (specifier !== 'tailwind-variants' && !specifier.startsWith('tailwind-variants/'))
      return null
    return 'A theme file exports a plain slots object. Call tv() where the component uses it (src/components/ui/table/ui.ts).'
  }
)

const noAppImportsInSharedUI = createImportRule(
  'open-pencil/no-app-imports-in-shared-ui',
  (sourceRel, _specifier, resolved) => {
    if (!sourceRel.startsWith('src/components/ui/')) return null
    if (resolved?.startsWith('src/app/')) {
      return 'Shared UI components must not import app services or stores. Pass data/actions in or move app-specific wrappers outside src/components/ui.'
    }
    return null
  }
)

const noPropertyPanelInternalsOutsidePanel = createImportRule(
  'open-pencil/no-property-panel-internals-outside-panel',
  (sourceRel, _specifier, resolved) => {
    if (!resolved?.startsWith('src/components/properties/')) return null
    if (sourceRel.startsWith('src/components/properties/')) return null
    if (sourceRel === 'src/components/DesignPanel.vue') return null
    return 'Property-panel internals must stay inside the property panel. Extract app-neutral UI before reusing elsewhere.'
  }
)

const MACOS_MODIFIER_GLYPH_PATTERN = /[⌘⌥⌃]/u

const noHardcodedMacOSShortcutGlyphs = createTextRule(
  'open-pencil/no-hardcoded-macos-shortcut-glyphs',
  (sourceRel, content) => {
    if (!sourceRel.endsWith('.vue')) return []
    const diagnostics: Array<{ message: string; line?: number; column?: number }> = []
    for (const match of content.matchAll(MACOS_MODIFIER_GLYPH_PATTERN)) {
      const before = content.slice(0, match.index)
      const lines = before.split('\n')
      diagnostics.push({
        message: 'Use formatShortcut() instead of hardcoding macOS-only modifier glyphs.',
        line: lines.length,
        column: lines.at(-1)?.length ?? 0
      })
    }
    return diagnostics
  }
)

const SHARED_TEST_ID_ALLOWLIST = new Set([
  'packages/vue/src/primitives/ColorPicker/ColorPickerRoot.vue'
])

const noProductionTestIdsInSharedLayers = createTextRule(
  'open-pencil/no-production-test-ids-in-shared-layers',
  (sourceRel, content) => {
    const inSharedLayer =
      sourceRel.startsWith('src/components/ui/') ||
      sourceRel.startsWith('packages/vue/src/primitives/')
    const isFixture = sourceRel.includes('/demo/') || sourceRel.endsWith('.stories.ts')
    if (!inSharedLayer || isFixture || SHARED_TEST_ID_ALLOWLIST.has(sourceRel)) return []

    const diagnostics: Array<{ message: string; line?: number; column?: number }> = []
    for (const match of content.matchAll(/\b(?:data-test-id|v-test-id|testId|testHook)\b/gu)) {
      const before = content.slice(0, match.index)
      const lines = before.split('\n')
      diagnostics.push({
        message:
          'Shared UI and SDK primitives must expose accessible semantics, data-slot anatomy, and domain state instead of production test IDs.',
        line: lines.length,
        column: lines.at(-1)?.length ?? 0
      })
    }
    return diagnostics
  }
)

const SHORTCUT_LABEL_PATTERN = /(?:Shift|Ctrl|Alt|Option|Cmd|Command|⌘|⇧|⌥|⌃)\s*[+)\w]/u

const noShortcutTextInLabels = createTextRule(
  'open-pencil/no-shortcut-text-in-labels',
  (sourceRel, content) => {
    if (
      sourceRel !== 'packages/vue/src/i18n/messages.ts' &&
      !sourceRel.startsWith('packages/vue/src/i18n/messages/') &&
      !sourceRel.startsWith('packages/vue/src/i18n/locales/')
    ) {
      return []
    }

    const diagnostics: Array<{ message: string; line?: number; column?: number }> = []
    for (const match of content.matchAll(
      /['"]([^'"]*(?:Shift|Ctrl|Alt|Option|Cmd|Command|⌘|⇧|⌥|⌃)[^'"]*)['"]/gu
    )) {
      if (!SHORTCUT_LABEL_PATTERN.test(match[1])) continue
      const before = content.slice(0, match.index)
      const lines = before.split('\n')
      diagnostics.push({
        message: 'Keep shortcuts in command metadata, not translated labels.',
        line: lines.length,
        column: lines.at(-1)?.length ?? 0
      })
    }
    return diagnostics
  }
)

const noUIImportsInCore = createImportRule(
  'open-pencil/no-ui-imports-in-core',
  (sourceRel, specifier) => {
    if (!sourceRel.startsWith('packages/core/src/')) return null
    if (
      specifier === 'vue' ||
      specifier.startsWith('@vueuse/') ||
      specifier === 'reka-ui' ||
      specifier.startsWith('#vue/') ||
      specifier.startsWith('@open-pencil/vue')
    ) {
      return 'Core must stay framework-agnostic and cannot import Vue/UI modules.'
    }
    return null
  }
)

export const openPencilArchitecturePlugin = {
  meta: { name: 'open-pencil-architecture', version: '0.0.0' },
  ruleDefinitions: [
    preferDomainFoldersOverFilenamePrefixes,
    noCrossPackageReexportShims,
    noGraphBuildersInFrontEnds,
    scriptsAreEntrypointShims,
    strictToolsLayout,
    strictTestFilePlacement,
    noUnitAssertionsInE2E,
    noE2EImportsInUnitTests,
    noRootMarkdownClutter,
    noPrototypeOrGeneratedImports,
    noPropertyPanelImportsInCanvas,
    noAppImportsInWorkspacePackages,
    noPackageInternalsInApp,
    noForeignPackageLocalAliases,
    noAppImportsComponentsOrViews,
    noComponentsImportViews,
    noViewsImportedOutsideEntry,
    noEditorImportsInCloudPortal,
    sdkOnlyImportsInEmbed,
    noTailwindVariantsInThemes,
    noNonUIImportsInSharedUI,
    noAppImportsInSharedUI,
    noPropertyPanelInternalsOutsidePanel,
    noProductionTestIdsInSharedLayers,
    noDynamicTailwindStateClasses,
    noVueTemplateUIHooksOrSVG,
    noNativeTitleAttributesInVue,
    noShortcutTextInLabels,
    noHardcodedMacOSShortcutGlyphs,
    noUIImportsInCore,
    uniqueComponentNames,
    multiWordComponentNames
  ]
}
