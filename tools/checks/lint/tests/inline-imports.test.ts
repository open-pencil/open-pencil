import { describe, expect, test } from 'bun:test'

import { lintFiles, ruleDiagnostics } from './helpers/lint.ts'

describe('@open-pencil/imports/no-inline-tauri', () => {
  const rule = '@open-pencil/imports/no-inline-tauri'
  const rules = { [rule]: 'error' }

  test('rejects an inline Tauri import in app code, and allows it only in the support gate files', async () => {
    const source =
      "export async function run() { const { invoke } = await import('@tauri-apps/api/core'); return invoke('x') }"
    const diagnostics = ruleDiagnostics(
      await lintFiles(
        {
          'src/app/document/save.ts': source,
          'src/app/shell/support/gate.ts': source,
          'src/app/shell/support/render.ts': source,
          'src/app/shell/support/detect.ts': source,
          'src/app/document/template.ts':
            'export const load = () => import(`@tauri-apps/api/core`)',
          'src/app/document/static.ts':
            "import { invoke } from '@tauri-apps/api/core'\nexport const run = () => invoke('x')",
          'src/app/document/lazy.ts': "export const load = () => import('./heavy')",
          'tests/helpers/tauri/mocks.ts': source
        },
        rules
      ),
      rule
    )
    expect(diagnostics.map((diagnostic) => diagnostic.filename).sort()).toEqual([
      expect.stringMatching(/src\/app\/document\/save\.ts$/),
      expect.stringMatching(/src\/app\/document\/template\.ts$/),
      expect.stringMatching(/src\/app\/shell\/support\/detect\.ts$/)
    ])
  })
})

describe('import boundary rules', () => {
  const violations = async (rule: string, sources: Record<string, string>) =>
    ruleDiagnostics(await lintFiles(sources, { [rule]: 'error' }), rule)
      .map((diagnostic) => diagnostic.filename?.split('/').pop())
      .sort()

  test('Core imports no UI framework, inline, static, or re-exported', async () => {
    expect(
      await violations('@open-pencil/imports/no-core-framework', {
        'packages/core/src/inline.ts': "export const load = () => import('@tauri-apps/api/core')",
        'packages/core/src/re-export.ts': "export { ref } from 'vue'",
        'packages/core/src/reka.ts': "import { DialogRoot } from 'reka-ui'\nexport { DialogRoot }",
        'packages/core/src/vueuse.ts': "export * from '@vueuse/core'",
        'packages/core/src/sdk.ts': "export * from '#vue/editor/commands/shortcut'",
        'packages/core/src/graph.ts': "export { SceneGraph } from '@open-pencil/scene-graph'",
        'packages/vue/src/ref.ts': "export { ref } from 'vue'"
      })
    ).toEqual(['inline.ts', 're-export.ts', 'reka.ts', 'sdk.ts', 'vueuse.ts'])
  })

  test('packages import no app code, by alias or by path', async () => {
    expect(
      await violations('@open-pencil/imports/no-app-in-packages', {
        'packages/vue/src/alias.ts': "export { IS_TAURI } from '@/constants'",
        'packages/vue/src/path.ts':
          "import { IS_TAURI } from '../../../src/constants'\nexport { IS_TAURI }",
        'packages/vue/src/own.ts': "export { version } from '../src/version'",
        'src/app/own.ts': "export { IS_TAURI } from '@/constants'"
      })
    ).toEqual(['alias.ts', 'path.ts'])
  })
})
