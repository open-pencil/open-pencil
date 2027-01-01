import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createPropsReader } from '#code-components/vite/props'

import { repoPath } from '@open-pencil/test-support/paths'

const ROOT = repoPath('packages/code-components')
const BUTTON = repoPath('packages/code-components/tests/fixtures/Button.tsx')
const WRAPPED = repoPath('packages/code-components/tests/fixtures/Wrapped.tsx')
const CONTROLS = repoPath('packages/code-components/tests/fixtures/Controls.tsx')
const FORWARDED = repoPath('packages/code-components/tests/fixtures/Forwarded.tsx')

test('a React component declares the props its types name, and not what its element takes', async () => {
  const reader = createPropsReader(ROOT)

  expect(await reader.props(BUTTON, 'Button')).toEqual([
    { name: 'label', required: true, types: ['String'] },
    {
      name: 'tone',
      required: false,
      types: ['String'],
      options: ['plain', 'loud'],
      default: 'plain'
    },
    { name: 'count', required: false, types: ['Number'], default: 2 },
    { name: 'busy', required: false, types: ['Boolean'] },
    { name: 'tags', required: false, types: ['Array'] },
    { name: 'icon', required: false, types: [] },
    { name: 'onPress', required: false, types: ['Function'] },
    { name: 'size', required: false, types: ['String'], options: ['sm', 'lg'] }
  ])
})

test('each component of a file has its own props, and what is no component has none', async () => {
  const reader = createPropsReader(ROOT)

  expect(await reader.props(BUTTON, 'Badge')).toEqual([
    { name: 'text', required: true, types: ['String'] }
  ])
  expect(await reader.props(BUTTON, 'SETTINGS')).toEqual([])
})

test('a component is found by the name it is exported by, and by default beside others', async () => {
  const reader = createPropsReader(ROOT)

  expect(await reader.props(BUTTON, 'Caption')).toEqual([
    { name: 'text', required: true, types: ['String'] },
    { name: 'strong', required: false, types: ['Boolean'], default: false }
  ])
  expect(await reader.props(BUTTON, 'Label')).toEqual([])
  expect(await reader.props(BUTTON)).toEqual([{ name: 'text', required: true, types: ['String'] }])
})

test('a file that is not there declares nothing', async () => {
  const reader = createPropsReader(ROOT)

  expect(
    await reader.props(repoPath('packages/code-components/tests/fixtures/None.tsx'), 'None')
  ).toEqual([])
})

test('a default export that wraps a component exported by name has its props', async () => {
  const reader = createPropsReader(ROOT)
  const props = await reader.props(WRAPPED, 'Wrapped')

  expect(props.map((prop) => prop.name)).toEqual([
    'open',
    'closed',
    'size',
    'width',
    'tags',
    'owner',
    'rows',
    'box'
  ])
  expect(await reader.props(WRAPPED)).toEqual(props)
  expect(await reader.props(FORWARDED)).toEqual(await reader.props(FORWARDED, 'Forwarded'))
  expect((await reader.props(FORWARDED))[0]).toEqual({
    name: 'text',
    required: true,
    types: ['String']
  })
})

test('a prop is read by the one value, the primitives, or the object its type names', async () => {
  const reader = createPropsReader(ROOT)

  expect(await reader.props(WRAPPED)).toEqual([
    { name: 'open', required: false, types: ['Boolean'], options: [true] },
    { name: 'closed', required: true, types: ['Boolean'], options: [false] },
    { name: 'size', required: false, types: ['String', 'Number'], default: 'md' },
    { name: 'width', required: false, types: ['Number', 'String'], default: 2 },
    // An array's default is read as its text, which is no value of the prop.
    { name: 'tags', required: false, types: ['Array'] },
    { name: 'owner', required: true, types: ['Object'] },
    { name: 'rows', required: false, types: ['Array'] },
    { name: 'box', required: false, types: ['Object'] }
  ])
})

test("a change to the project's config changes the types its components are read with", async () => {
  const root = mkdtempSync(join(tmpdir(), 'code-components-config-'))
  const config = (folder: string) =>
    writeFileSync(
      join(root, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true, paths: { '#kinds': [`./${folder}.ts`] } } })
    )
  try {
    writeFileSync(join(root, 'old.ts'), "export type Kind = 'a' | 'b'")
    writeFileSync(join(root, 'new.ts'), "export type Kind = 'c' | 'd'")
    const file = join(root, 'Tag.tsx')
    writeFileSync(
      file,
      `import type { Kind } from '#kinds'
      export function Tag({ kind }: { kind: Kind }) { return <b>{kind}</b> }`
    )
    config('old')
    const reader = createPropsReader(root)
    expect((await reader.props(file, 'Tag'))[0]?.options).toEqual(['a', 'b'])

    config('new')
    reader.changed()
    expect((await reader.props(file, 'Tag'))[0]?.options).toEqual(['c', 'd'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the comment before a prop says how the panel shows and edits it', async () => {
  const reader = createPropsReader(ROOT)

  expect(await reader.props(CONTROLS, 'Swatch')).toEqual([
    {
      name: 'gap',
      required: false,
      types: ['Number'],
      default: 8,
      description: 'Space between items',
      min: 0,
      max: 64,
      step: 4,
      unit: 'px'
    },
    {
      name: 'accent',
      required: false,
      types: ['String'],
      default: '#0090ff',
      control: 'color',
      label: 'Accent colour'
    },
    {
      name: 'size',
      required: false,
      types: ['String'],
      options: ['sm', 'lg', 'extra large'],
      default: 'sm',
      optionLabels: { sm: 'Small', lg: 'Large size', 'extra large': 'Largest' }
    },
    // A control the editor has none of, and a number that is none, say nothing.
    { name: 'title', required: false, types: ['String'], default: '', placeholder: 'Type a title' }
  ])
})
