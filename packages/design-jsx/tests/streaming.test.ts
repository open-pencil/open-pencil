import { describe, expect, it } from 'bun:test'

import {
  buildComponent,
  createElement,
  createStreamingJSXParser,
  resolveToTree,
  type JSXPreviewNode,
  type TreeNode
} from '#design-jsx/index'

function withoutPositions(tree: JSXPreviewNode | null): TreeNode | null {
  if (!tree) return null
  return {
    type: tree.type,
    props: tree.props,
    children: tree.children.flatMap<string | TreeNode>((child) => {
      if (typeof child === 'string') return [child]
      const result = withoutPositions(child)
      return result ? [result] : []
    })
  }
}

function preview(source: string) {
  return createStreamingJSXParser().append(source)
}

describe('streaming Design JSX', () => {
  it('projects open containers and growing text without closing tags', () => {
    const parser = createStreamingJSXParser()
    const first = parser.append('<Frame w={400} bg="#fff"><Text size={24}>Hello')
    expect(withoutPositions(first.tree)).toEqual({
      type: 'frame',
      props: { w: 400, bg: '#fff' },
      children: [{ type: 'text', props: { size: 24 }, children: ['Hello'] }]
    })
    const next = parser.append(' world</Text></Frame>')
    expect(next.tree?.sourceStart).toBe(first.tree?.sourceStart)
    expect(withoutPositions(first.tree)?.children).toEqual([
      { type: 'text', props: { size: 24 }, children: ['Hello'] }
    ])
    expect(next.pending).toEqual([])
  })

  it.each(['<', '<Frame', '<Frame w={', '<Frame bg="red', '<Frame w={20}', '<Frame /'])(
    'does not publish a recovered but incomplete opening: %s',
    (source) => {
      expect(preview(source).tree).toBeNull()
    }
  )

  it('keeps complete siblings while the next opening is incomplete', () => {
    const result = preview('<Frame><Text>Hello</Text><Rectangle w={20}')
    expect(withoutPositions(result.tree)?.children).toEqual([
      { type: 'text', props: {}, children: ['Hello'] }
    ])
    expect(result.pending.length).toBeGreaterThan(0)
  })

  it('never treats JSX inside a deferred JavaScript expression as children', () => {
    const result = preview(
      '<Frame>{items.map(x => <Text>{x.name}</Text>)}<Text>Static</Text></Frame>'
    )
    expect(withoutPositions(result.tree)?.children).toEqual([
      { type: 'text', props: {}, children: ['Static'] }
    ])
    expect(result.pending.some(({ reason }) => reason === 'unsupported')).toBe(true)
  })

  it('defers calls rather than executing them', () => {
    const result = preview(
      '<Frame w={(() => { throw new Error("executed") })()}><Text>Safe</Text></Frame>'
    )
    expect(result.tree?.props).toEqual({})
    expect(result.pending).toHaveLength(1)
  })

  it('defers an element with a spread', () => {
    expect(preview('<Frame {...props} />').tree).toBeNull()
  })

  const fixtures = [
    '<Frame w={400} bg="#fff"><Text size={24}>Hello</Text><Rect w={-20} visible /></Frame>',
    '<Text>Hello &amp; goodbye &#x1F600;</Text>',
    '<Text>{"hello\\nworld"}{42}{false}{null}</Text>',
    '<Frame strokeDash={[2, 4]} bind={{width: "id", nested: {value: -2}}} />',
    '<Frame><Text>\n  hello\n  world\n</Text></Frame>',
    '<Frame name="hello &quot;world&quot;" />',
    '<><Text>One</Text><Text>Two</Text></>',
    '<Frame><><Text>One</Text><Text>Two</Text></></Frame>',
    '<svg viewBox="0 0 24 24"><path d="M0 0L2 2" /></svg>',
    '<Text><Paragraph list="ordered">Hello <Span weight={700}>bold</Span> world</Paragraph></Text>'
  ]

  it.each(fixtures)('matches complete JSX semantics: %s', (source) => {
    const expected = resolveToTree(createElement(buildComponent(source), null))
    expect(withoutPositions(preview(source).tree)).toEqual(expected)
  })

  it.each(fixtures)('is independent of every two-chunk boundary: %s', (source) => {
    const expected = preview(source)
    for (let split = 0; split <= source.length; split++) {
      const parser = createStreamingJSXParser()
      parser.append(source.slice(0, split))
      expect(parser.append(source.slice(split))).toEqual(expected)
    }
  })

  it('supports one-code-unit chunks, including entities and surrogate pairs', () => {
    const source = '<Text>Hello &amp; goodbye 😀</Text>'
    const parser = createStreamingJSXParser()
    let result = parser.append('')
    // eslint-disable-next-line typescript-eslint/prefer-for-of -- Deliberately split UTF-16 surrogate pairs, unlike for-of.
    for (let index = 0; index < source.length; index++) result = parser.append(source[index] ?? '')
    expect(result).toEqual(preview(source))
    expect(preview('<Text>Hello &am').tree?.children).toEqual(['Hello '])
    expect(preview('<Text>Hello \uD83D').tree?.children).toEqual(['Hello '])
  })

  it('reuses long prefixes without changing earlier node identities', () => {
    const prefix = '<Frame>' + '<Text>Repeated sibling</Text>'.repeat(100)
    const parser = createStreamingJSXParser()
    const first = parser.append(prefix)
    const tail = '<Text>Last</Text></Frame>'
    let result = first
    for (const chunk of tail) result = parser.append(chunk)
    expect(result).toEqual(preview(prefix + tail))
    expect(result.tree?.children.slice(0, 100)).toEqual(first.tree?.children)
  })

  it.each([
    'globalThis',
    'Math.random()',
    'new Date()',
    '({ get width() { throw 1 } })',
    '{["width"]: 2}',
    '{...props}',
    '[...items]',
    '/regex/',
    '2n',
    '1e999'
  ])('defers non-data expressions: %s', (expression) => {
    const result = preview(`<Frame w={${expression}} />`)
    expect(result.tree?.props).toEqual({})
    expect(result.pending.some(({ reason }) => reason === 'unsupported')).toBe(true)
  })

  it('keeps special attribute keys as own data properties', () => {
    const result = preview('<Frame __proto__={{polluted: true}} />')
    expect(Object.getPrototypeOf(result.tree?.props)).toBe(Object.prototype)
    expect(Object.hasOwn(result.tree?.props ?? {}, '__proto__')).toBe(true)
  })

  it('reports deferred non-scalar children', () => {
    expect(preview('<Text>{["not", "yet"]}</Text>').pending).toHaveLength(1)
  })

  it('can reset without retaining the preceding tool call', () => {
    const parser = createStreamingJSXParser()
    parser.append('<Frame><Text>Old')
    parser.reset()
    expect(parser.append('<Text>New</Text>')).toEqual(preview('<Text>New</Text>'))
  })

  it('bounds source size and projection depth', () => {
    const parser = createStreamingJSXParser()
    expect(() => parser.append('x'.repeat(128_001))).toThrow(RangeError)
    expect(parser.append('<Text>OK</Text>').tree?.type).toBe('text')
    expect(() => preview('<Frame>'.repeat(102))).toThrow(RangeError)
    expect(() => preview('<Frame>' + '<Rect/>'.repeat(10_000) + '</Frame>')).toThrow(RangeError)
  })
})

describe('streaming a Spec', () => {
  const spec = (source: string) => {
    const { tree } = preview(source)
    return tree && { markdown: tree.props.markdown, w: tree.props.w, streaming: tree.streaming }
  }

  it('shows the Markdown of a JS string as it is written', () => {
    expect(spec('<Spec w={400} markdown={"# Title\\n\\nSome **bo')).toEqual({
      markdown: '# Title\n\nSome **bo',
      w: 400,
      streaming: 'markdown'
    })
  })

  it('shows an attribute string as it is written', () => {
    expect(spec('<Spec markdown="Words &amp; more &am')?.markdown).toBe('Words & more ')
  })

  it('reads no words of an unfinished attribute string as props of their own', () => {
    expect(preview('<Spec x={1} markdown="Write markdown').tree?.props).toEqual({
      x: 1,
      markdown: 'Write markdown'
    })
    expect(preview('<Spec x={1} markdown="Write markdown" />').tree?.props).toEqual({
      x: 1,
      markdown: 'Write markdown'
    })
  })

  it('keeps a nested Spec while the brace after its Markdown is still to come', () => {
    const parser = createStreamingJSXParser()
    const markdown = () => {
      const [child] = parser.append('').tree?.children ?? []
      return typeof child === 'object' ? child.props.markdown : undefined
    }
    parser.append('<Frame><Spec markdown={"# Do')
    expect(markdown()).toBe('# Do')
    parser.append('ne"')
    expect(markdown()).toBe('# Done')
    parser.append('}')
    expect(markdown()).toBe('# Done')
  })

  it('streams an attribute string in either quote, nested or not', () => {
    expect(spec("<Spec markdown='Hello world")?.markdown).toBe('Hello world')
    const nested = preview('<Frame w={400}><Spec markdown="Hello').tree
    expect(withoutPositions(nested)).toEqual({
      type: 'frame',
      props: { w: 400 },
      children: [{ type: 'spec', props: { markdown: 'Hello' }, children: [] }]
    })
  })

  it('keeps a nested Spec while its closing /> is still being written', () => {
    const parser = createStreamingJSXParser()
    const shown = (chunk: string) => withoutPositions(parser.append(chunk).tree)
    const frame = {
      type: 'frame',
      props: {},
      children: [{ type: 'spec', props: { markdown: 'Hello' }, children: [] }]
    }
    expect(shown('<Frame><Spec markdown="Hello" ')).toEqual(frame)
    expect(shown('/')).toEqual(frame)
    expect(shown('>')).toEqual(frame)
  })

  it('reads an escape only once it ends', () => {
    expect(spec('<Spec markdown={"Line\\')?.markdown).toBe('Line')
    expect(spec('<Spec markdown={"Smile \\u{1F6')?.markdown).toBe('Smile ')
  })

  it('keeps the whole Markdown while the props after it are written', () => {
    expect(spec('<Spec markdown={"# Done"} w={4')).toEqual({
      markdown: '# Done',
      w: undefined,
      streaming: 'markdown'
    })
    expect(spec('<Spec markdown={"# Done"} w={400} />')).toEqual({
      markdown: '# Done',
      w: 400,
      streaming: undefined
    })
  })

  it('waits for any other element, and for a Spec whose Markdown has not begun', () => {
    expect(preview('<Frame w={400} name="Card').tree).toBeNull()
    expect(preview('<Spec w={400} ').tree).toBeNull()
    expect(preview('<Spec markdown={`# Title').tree).toBeNull()
  })
})
