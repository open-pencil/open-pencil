import { expect } from 'bun:test'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { ComponentStyling } from '#dom-css/export'
import { exportStorybook } from '#dom-css/index'
import { createSSRApp, h, type Component } from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import { renderToString } from 'vue/server-renderer'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { linkedApp } from './app'

/** The packages generated code imports, linked so it resolves them as an app would. */
const APP_PACKAGES = ['vue', 'reka-ui', '@iconify/vue', 'storybook', 'shaders', 'tailwind-variants']

const app = linkedApp('open-pencil-vue-', APP_PACKAGES)

/** Removes the app the generated components are written into; once a test file is done with it. */
export const removeApp = () => app.remove()

/**
 * Writes generated files into the app, in a folder named `name`, each single-file component
 * compiled, since `./Name.vue` resolves to `Name.vue.ts`; returns the folder.
 */
export async function compiled(
  name: string,
  files: readonly { path: string; content: string }[]
): Promise<string> {
  const folder = await app.folder(name)
  for (const file of files.filter((item) => item.path.endsWith('.vue'))) {
    const id = file.path.slice(0, -'.vue'.length)
    // A component with only a template is valid, but compiles through a script of its own,
    // which the parser keeps only when told to keep empty blocks.
    const templateOnly = !file.content.includes('<script')
    const source = templateOnly
      ? `<script setup lang="ts"></script>\n${file.content}`
      : file.content
    const { descriptor, errors } = parse(source, {
      filename: file.path,
      ignoreEmpty: !templateOnly
    })
    expect(errors).toEqual([])
    const script = compileScript(descriptor, { id, inlineTemplate: true })
    await writeFile(join(folder, `${file.path}.ts`), script.content)
  }
  return folder
}

/** Exports a fixture's set to Vue stories and loads the component and stories it writes. */
export async function generate(
  fixture: { graph: SceneGraph; set: SceneNode },
  styling?: ComponentStyling
) {
  const files = await exportStorybook(fixture.graph, { framework: 'vue', styling })
  const source = (suffix: string) =>
    String(files.find((file) => file.path.endsWith(suffix))?.content)
  const name = fixture.set.name
  const folder = await compiled(
    name,
    files.map((file) => ({ path: file.path, content: String(file.content) }))
  )
  await writeFile(join(folder, `${name}.stories.ts`), source('.stories.ts'))
  const component: { default: Component } = await import(join(folder, `${name}.vue.ts`))
  const stories: Record<string, { args?: Record<string, unknown>; play?: unknown }> = await import(
    join(folder, `${name}.stories.ts`)
  )
  return { files, component: component.default, stories }
}

/** Rendered markup without the comments Vue marks fragments and absent branches with. */
export const withoutComments = (html: string) => html.replace(/<!--.*?-->/g, '')

export function render(component: Component, props: Record<string, unknown> = {}): Promise<string> {
  return renderToString(createSSRApp({ render: () => h(component, props) }))
}
