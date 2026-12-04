import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type { ComponentStyling } from '#dom-css/export'
import { exportStorybook } from '#dom-css/index'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

/** The packages generated code imports, linked so it resolves them as an app would. */
const APP_PACKAGES = [
  'react',
  'react-dom',
  'radix-ui',
  '@iconify/react',
  'shaders',
  'storybook',
  '@types/react',
  'tailwind-variants'
]

/** An app folder with the packages linked, which generated components are written into. */
async function linkedApp(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'open-pencil-react-'))
  await mkdir(join(folder, 'node_modules'))
  await mkdir(join(folder, 'node_modules', '@iconify'))
  await mkdir(join(folder, 'node_modules', '@types'))
  for (const name of APP_PACKAGES)
    await symlink(
      dirname(Bun.resolveSync(`${name}/package.json`, import.meta.dir)),
      join(folder, 'node_modules', name)
    )
  return folder
}

let app: Promise<string> | undefined

/**
 * Removes the app folder once a test file is done with it: each file that generates components
 * calls it in `afterAll`, since the files of a run share this module, and the next makes its own.
 */
export async function removeApp(): Promise<void> {
  const folder = await app
  app = undefined
  if (folder) await rm(folder, { recursive: true, force: true })
}

/** The props a generated component or story takes. */
export type Props = Record<string, unknown>

/** Exports a fixture's set to React stories and loads the component and stories it writes. */
export async function generate(
  fixture: { graph: SceneGraph; set: SceneNode },
  styling?: ComponentStyling
) {
  const files = await exportStorybook(fixture.graph, { framework: 'react', styling })
  const name = fixture.set.name
  // Bun caches a folder's listing once it imports from it, so each export gets its own.
  app ??= linkedApp()
  const folder = await mkdtemp(join(await app, `${name}-`))
  for (const file of files) await writeFile(join(folder, file.path), file.content)
  const module: Record<string, ComponentType<Props>> = await import(join(folder, `${name}.tsx`))
  const stories: Record<string, { args?: Props; play?: unknown }> = await import(
    join(folder, `${name}.stories.ts`)
  )
  const component = module[name]
  if (!component) throw new Error(`${name}.tsx exports no ${name}`)
  return { files, component, stories, folder }
}

const CSS_MODULES =
  "declare module '*.module.css' { const styles: Record<string, string>; export default styles }"

/** A generated component's type errors, checked as an app's strict TypeScript would. */
export async function typeErrors(folder: string, name: string): Promise<string[]> {
  await writeFile(join(folder, 'css-modules.d.ts'), CSS_MODULES)
  const program = ts.createProgram(
    [join(folder, `${name}.tsx`), join(folder, 'css-modules.d.ts')],
    {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2022,
      types: []
    }
  )
  return ts
    .getPreEmitDiagnostics(program)
    .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
}

export const render = (component: ComponentType<Props>, props: Props = {}) =>
  renderToStaticMarkup(createElement(component, props))
