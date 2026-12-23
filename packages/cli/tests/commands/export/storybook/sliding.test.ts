import { expect, test } from 'bun:test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runCLI } from '#cli-tests/helpers/run'

import { BUILTIN_IO_FORMATS, IORegistry } from '@open-pencil/core/io'
import { emptyBehaviour, withBehaviour } from '@open-pencil/scene-graph/behaviours'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

/** A collapsible that eases open: with Tailwind, React imports its keyframes from a sheet. */
async function writeCollapsibleFixture(dir: string): Promise<string> {
  const graph = makeSceneGraph()
  const set = graph.createNode('COMPONENT_SET', graph.addPage('Library').id, {
    name: 'Disclosure',
    componentPropertyDefinitions: [
      {
        id: 'open',
        name: 'Open',
        type: 'VARIANT',
        defaultValue: 'No',
        variantOptions: ['No', 'Yes']
      }
    ]
  })
  for (const open of ['No', 'Yes']) {
    const variant = graph.createNode('COMPONENT', set.id, {
      name: `Open=${open}`,
      componentPropertyValues: { open },
      width: 40,
      height: 22
    })
    const layers = open === 'Yes' ? ['trigger', 'content'] : ['trigger']
    for (const part of layers) {
      graph.createNode('FRAME', variant.id, {
        name: part,
        componentPropertyReferences: [{ propertyId: `${part}-slot`, field: 'SLOT_CONTENT' }],
        width: 40,
        height: 10
      })
    }
  }
  graph.updateNode(set.id, {
    pluginData: withBehaviour(set, {
      ...emptyBehaviour('collapsible'),
      booleans: { open: { propertyId: 'open', on: 'Yes', off: 'No' } },
      parts: { trigger: 'trigger-slot', content: 'content-slot' },
      transition: { duration: 0.2, easing: easingPreset('OUT_CUBIC') }
    })
  })
  const file = join(dir, 'collapsible.fig')
  const result = await new IORegistry(BUILTIN_IO_FORMATS).writeDocument('fig', graph)
  await Bun.write(file, result.data)
  return file
}

test('export CLI replaces the keyframes sheet of a sliding component when it runs again', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const output = join(dir, 'stories')
  const figPath = await writeCollapsibleFixture(dir)
  const args = ['export', figPath, '--format', 'storybook', '--fonts', 'none', '--no-design-images']
  args.push('--framework', 'react', '--css', 'tailwind', '--output', output)
  for (const run of [1, 2]) {
    const { stderr, exitCode } = await runCLI(args)
    expect({ run, stderr, exitCode }).toEqual({ run, stderr: '', exitCode: 0 })
  }
  expect(await Bun.file(join(output, 'Disclosure.css')).exists()).toBe(true)
}, 60_000)
