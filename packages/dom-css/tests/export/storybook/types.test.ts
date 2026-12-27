import { afterAll, describe, expect, test } from 'bun:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { switchSet } from '#dom-css-tests/behaviours/fixtures/controls'
import { linkedApp } from '#dom-css-tests/export/components/app'
import type { StoryPlan } from '#dom-css/export/storybook/export'
import { exportStorybook, type StoryFormat, type StorybookFramework } from '#dom-css/index'
import ts from 'typescript'

/** Everything generated stories import, linked so they resolve as in a Storybook project. */
const app = linkedApp('open-pencil-stories-', [
  'react',
  'react-dom',
  '@types/react',
  'radix-ui',
  '@iconify/react',
  'vue',
  'reka-ui',
  '@iconify/vue',
  'shaders',
  'storybook',
  'tailwind-variants',
  '@storybook/react-vite',
  '@storybook/vue3-vite',
  '@storybook/html-vite'
])
afterAll(() => app.remove())

/** What a project declares for the stylesheets stories import; vue-tsc reads `.vue` files itself. */
const DECLARATIONS = "declare module '*.css'"

const COMPILER_OPTIONS = {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  jsx: 'react-jsx',
  module: 'esnext',
  moduleResolution: 'bundler',
  target: 'es2022',
  lib: ['es2023', 'dom', 'dom.iterable'],
  types: []
}

const VUE_TSC = join(
  dirname(Bun.resolveSync('vue-tsc/package.json', import.meta.dir)),
  'bin/vue-tsc.js'
)

/** A CSF 4 project's `.storybook/preview.ts`, which its stories import their meta from. */
const preview = (framework: StorybookFramework) =>
  `import { definePreview } from '@storybook/${framework === 'vue' ? 'vue3' : framework}-vite'\nexport default definePreview({ addons: [] })\n`

/** Each kind of story file: a generated component's, static variants, and a gallery. */
const PLANS: Record<string, StoryPlan> = {
  component: {},
  variants: { generate: false },
  gallery: { generate: false, stories: 'gallery' }
}

/** The type errors of every story file an export writes, as a strict project would see them. */
async function storyTypeErrors(
  framework: StorybookFramework,
  format: StoryFormat,
  plan: StoryPlan
): Promise<string[]> {
  const folder = await app.folder(`${framework}-${format}`)
  // The preview sits beside the export's folder, as `.storybook/` sits beside `src/`.
  await writeFile(join(dirname(folder), `${framework}-preview.ts`), preview(framework))
  const files = await exportStorybook(switchSet().graph, {
    framework,
    format,
    preview: `../${framework}-preview`,
    plan: () => plan
  })
  for (const file of files) {
    await mkdir(dirname(join(folder, file.path)), { recursive: true })
    await writeFile(join(folder, file.path), file.content)
  }
  await writeFile(join(folder, 'declarations.d.ts'), DECLARATIONS)
  const stories = files.filter((file) => file.path.endsWith('.stories.ts'))
  expect(stories.length).toBeGreaterThan(0)
  // vue-tsc reads the project file; Vue stories import `.vue` components only it can type.
  await writeFile(
    join(folder, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: COMPILER_OPTIONS,
      files: [...stories.map((file) => file.path), 'declarations.d.ts']
    })
  )
  if (framework === 'vue') return vueTypeErrors(folder)
  const { options } = ts.convertCompilerOptionsFromJson(COMPILER_OPTIONS, folder)
  const program = ts.createProgram(
    [...stories.map((file) => join(folder, file.path)), join(folder, 'declarations.d.ts')],
    options
  )
  return ts
    .getPreEmitDiagnostics(program)
    .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
}

/** vue-tsc's errors for the project in `folder`; a compiler that fails to start counts too. */
function vueTypeErrors(folder: string): string[] {
  const result = Bun.spawnSync([process.execPath, VUE_TSC, '-p', join(folder, 'tsconfig.json')], {
    cwd: folder
  })
  if (result.exitCode === 0) return []
  const output = `${result.stdout.toString()}${result.stderr.toString()}`.trim()
  return output ? output.split('\n') : [`vue-tsc exited with ${result.exitCode}`]
}

describe('generated stories type-check against Storybook', () => {
  const cases: [StorybookFramework, StoryFormat][] = [
    ['react', 'csf3'],
    ['react', 'csf4'],
    ['vue', 'csf3'],
    ['vue', 'csf4'],
    ['html', 'csf3']
  ]
  for (const [framework, format] of cases) {
    for (const [kind, plan] of Object.entries(PLANS)) {
      if (framework === 'html' && kind === 'component') continue
      test(`${framework} ${format} ${kind}`, async () => {
        expect(await storyTypeErrors(framework, format, plan)).toEqual([])
      }, 30_000)
    }
  }
})

test('CSF 4 stories refuse an empty preview import', async () => {
  expect(exportStorybook(switchSet().graph, { format: 'csf4', preview: ' ' })).rejects.toThrow(
    'CSF 4 stories need a preview to import.'
  )
})

test('CSF 4 stories refuse the HTML renderer, which has no definePreview', async () => {
  expect(exportStorybook(switchSet().graph, { framework: 'html', format: 'csf4' })).rejects.toThrow(
    'CSF 4 stories need React or Vue'
  )
})
