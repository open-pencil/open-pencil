/** @jsxImportSource @open-pencil/design-jsx */
import { describe, expect, test } from 'bun:test'

import { Frame, Instance, Paragraph, Span, Text, solid, type TreeNode } from '#design-jsx/index'

describe('JSX runtime', () => {
  test('builds the same tree as the element functions', () => {
    const tree: TreeNode = (
      <Frame w={320} p={16} fill={solid('#FFFFFF')}>
        <Text>Hello</Text>
      </Frame>
    )
    expect(tree).toEqual(
      Frame({ w: 320, p: 16, fill: solid('#FFFFFF'), children: [Text({ children: 'Hello' })] })
    )
  })

  test('types the instance tag as the Instance element', () => {
    expect(<instance of="Pill" size="lg" properties={{ mask: 'circle' }} />).toEqual(
      Instance({ of: 'Pill', size: 'lg', properties: { mask: 'circle' } })
    )
  })

  test('flattens mapped children', () => {
    const labels = ['One', 'Two']
    const tree = (
      <Frame>
        {labels.map((label) => (
          <Text>{label}</Text>
        ))}
      </Frame>
    )
    expect(tree.children).toEqual(labels.map((label) => Text({ children: label })))
  })

  test('inlines nested fragments into their parent', () => {
    const tree = (
      <Frame>
        <>
          <Text>One</Text>
          <Text>Two</Text>
        </>
      </Frame>
    )
    expect(tree.children).toEqual([Text({ children: 'One' }), Text({ children: 'Two' })])
  })

  test('types the links and letter case of characters and the ticks of a checklist', () => {
    const tree = (
      <Text>
        <Paragraph list="checklist" checked>
          <Span href="https://example.com" textCase="small_caps">
            Ship
          </Span>
        </Paragraph>
      </Text>
    )
    expect(tree.children).toEqual([
      Paragraph({
        list: 'checklist',
        checked: true,
        children: [Span({ href: 'https://example.com', textCase: 'small_caps', children: 'Ship' })]
      })
    ])
  })

  test('builds rich text from spans and paragraphs', () => {
    const tree = (
      <Text size={24}>
        <Paragraph list="ordered" level={2}>
          Hello <Span weight={700}>world</Span>
        </Paragraph>
      </Text>
    )
    expect(tree).toEqual({
      type: 'text',
      props: { size: 24 },
      children: [
        {
          type: 'text-paragraph',
          props: { list: 'ordered', level: 2 },
          children: ['Hello ', { type: 'text-span', props: { weight: 700 }, children: ['world'] }]
        }
      ]
    })
  })
})
