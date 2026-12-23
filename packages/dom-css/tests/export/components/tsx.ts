import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { ComponentStyling } from '#dom-css/export'
import { exportStorybook } from '#dom-css/index'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { linkedApp } from './app'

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

const app = linkedApp('open-pencil-react-', APP_PACKAGES)

/** Removes the app the generated components are written into; once a test file is done with it. */
export const removeApp = () => app.remove()

/** The props a generated component or story takes. */
export type Props = Record<string, unknown>

/** Exports a fixture's set to React stories and loads the component and stories it writes. */
export async function generate(
  fixture: { graph: SceneGraph; set: SceneNode },
  styling?: ComponentStyling
) {
  const files = await exportStorybook(fixture.graph, { framework: 'react', styling })
  const name = fixture.set.name
  const folder = await written(name, files)
  const module: Record<string, ComponentType<Props>> = await import(join(folder, `${name}.tsx`))
  const stories: Record<string, { args?: Props; play?: unknown }> = await import(
    join(folder, `${name}.stories.ts`)
  )
  const component = module[name]
  if (!component) throw new Error(`${name}.tsx exports no ${name}`)
  return { files, component, stories, folder }
}

/** Writes generated files into the app, in a folder named `name`, and returns that folder. */
export async function written(
  name: string,
  files: readonly { path: string; content: string | Uint8Array }[]
): Promise<string> {
  const folder = await app.folder(name)
  for (const file of files) await writeFile(join(folder, file.path), file.content)
  return folder
}

/** What a bundler's client types declare: CSS modules, and stylesheets imported for effect. */
const CSS_MODULES =
  "declare module '*.module.css' { const styles: Record<string, string>; export default styles }\n" +
  "declare module '*.css' {}"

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
