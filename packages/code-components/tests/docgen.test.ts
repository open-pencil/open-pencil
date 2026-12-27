import { expect, test } from 'bun:test'

import { createPropsReader } from '#code-components/docgen'

import { repoPath } from '@open-pencil/test-support/paths'

const ROOT = repoPath('packages/code-components')
const BUTTON = repoPath('packages/code-components/tests/fixtures/Button.tsx')
const WRAPPED = repoPath('packages/code-components/tests/fixtures/Wrapped.tsx')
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

  expect(props.map((prop) => prop.name)).toEqual(['open', 'closed', 'size', 'width', 'tags'])
  expect(await reader.props(WRAPPED)).toEqual(props)
  expect(await reader.props(FORWARDED)).toEqual(await reader.props(FORWARDED, 'Forwarded'))
  expect((await reader.props(FORWARDED))[0]).toEqual({
    name: 'text',
    required: true,
    types: ['String']
  })
})

test('a prop of one boolean value is picked, and one of several primitives keeps its default', async () => {
  const reader = createPropsReader(ROOT)

  expect(await reader.props(WRAPPED)).toEqual([
    { name: 'open', required: false, types: ['Boolean'], options: [true] },
    { name: 'closed', required: true, types: ['Boolean'], options: [false] },
    { name: 'size', required: false, types: ['String', 'Number'], default: 'md' },
    { name: 'width', required: false, types: ['Number', 'String'], default: 2 },
    // An array's default is read as its text, which is no value of the prop.
    { name: 'tags', required: false, types: ['Array'] }
  ])
})
