import { afterAll, expect } from 'bun:test'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type { ComponentStyling } from '#dom-css/export'
import { exportStorybook } from '#dom-css/index'
import { createSSRApp, h, type Component } from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import { renderToString } from 'vue/server-renderer'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

/** The packages generated code imports, linked so it resolves them as an app would. */
const APP_PACKAGES = ['vue', 'reka-ui', '@iconify/vue', 'storybook', 'shaders']

const output = await mkdtemp(join(tmpdir(), 'open-pencil-vue-'))
await mkdir(join(output, 'node_modules'))
await mkdir(join(output, 'node_modules', '@iconify'))
for (const name of APP_PACKAGES)
  await symlink(
    dirname(Bun.resolveSync(`${name}/package.json`, import.meta.dir)),
    join(output, 'node_modules', name)
  )
afterAll(() => rm(output, { recursive: true, force: true }))

/** Exports a fixture's set to Vue stories and loads the component and stories it writes. */
export async function generate(
  fixture: { graph: SceneGraph; set: SceneNode },
  styling?: ComponentStyling
) {
  const files = await exportStorybook(fixture.graph, { framework: 'vue', styling })
  const source = (suffix: string) =>
    String(files.find((file) => file.path.endsWith(suffix))?.content)
  const name = fixture.set.name
  // Bun caches a folder's listing once it imports from it, so each export gets its own.
  const folder = await mkdtemp(join(output, `${name}-`))
  // `./Name.vue` resolves to `Name.vue.ts`, so components and stories import compiled ones.
  for (const file of files.filter((item) => item.path.endsWith('.vue'))) {
    const id = file.path.slice(0, -'.vue'.length)
    const { descriptor, errors } = parse(String(file.content), { filename: file.path })
    expect(errors).toEqual([])
    const script = compileScript(descriptor, { id, inlineTemplate: true })
    await writeFile(join(folder, `${file.path}.ts`), script.content)
  }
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
