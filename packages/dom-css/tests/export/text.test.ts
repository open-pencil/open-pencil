import { describe, expect, test } from 'bun:test'

import { cssFontFamily, letterSpacingRoomCSS } from '#dom-css/export/css'
import { serializeHTML, serializeTailwindClasses } from '#dom-css/export/html'
import { sceneNodeToDesignDocument } from '#dom-css/export/projection'
import {
  sceneNodesToTailwindJSX,
  sceneNodesToTailwindJSXWithLayers
} from '#dom-css/export/tailwind-jsx'
import { compileTailwindCSS } from '#dom-css/import/tailwind'
import { generate, parse, walk } from 'css-tree'

import {
  SceneGraph,
  type Fill,
  type SceneNode,
  type TextParagraphStyle
} from '@open-pencil/scene-graph'
import { parseCSSFontFamily } from '@open-pencil/scene-graph/css'

const RED: Fill = {
  type: 'SOLID',
  color: { r: 1, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true
}
/** A link that runs script, which no export may write. */
const SCRIPT_SCHEME = ['java', 'script:'].join('')
const PLAIN: TextParagraphStyle = { listType: 'NONE', indentation: 0 }

function text(props: Parameters<SceneGraph['createNode']>[2]) {
  const graph = new SceneGraph()
  const node = graph.createNode('TEXT', graph.getPages()[0].id, {
    fontFamily: 'Inter',
    fontSize: 16,
    width: 200,
    height: 40,
    ...props
  })
  const document = sceneNodeToDesignDocument(graph, node.id, { includeSourceIds: false })
  return { graph, node, document, html: serializeHTML(document) }
}

describe('text export', () => {
  test('writes runs as spans that set only what differs from the text', () => {
    const { html } = text({
      text: 'Hello world',
      styleRuns: [
        { start: 0, length: 5, style: { fontWeight: 700 } },
        { start: 6, length: 5, style: { fills: [RED], fontSize: 24 } }
      ]
    })
    expect(html).toContain(
      '<span style="font-weight: 700">Hello</span> <span style="color: #FF0000; font-size: 24px">world</span>'
    )
  })

  test('decorates the text when every character is decorated alike, with all its details', () => {
    const { html } = text({
      text: 'Linked',
      textDecoration: 'UNDERLINE',
      textDecorationStyle: 'WAVY',
      textDecorationFills: [RED],
      textDecorationThickness: 2,
      textUnderlineOffset: 4,
      textDecorationSkipInk: false
    })
    expect(html).toContain(
      'text-decoration-line: underline; text-decoration-style: wavy; text-decoration-color: #FF0000; ' +
        'text-decoration-thickness: 2px; text-underline-offset: 4px; text-decoration-skip-ink: none'
    )
    expect(html).not.toContain('<span style="text-decoration')
  })

  test('decorates spans when decorations differ, since CSS cannot take one off a descendant', () => {
    const { html } = text({
      text: 'on off',
      textDecoration: 'UNDERLINE',
      styleRuns: [{ start: 2, length: 4, style: { textDecoration: 'NONE' } }]
    })
    expect(html).toContain('<span style="text-decoration-line: underline">on</span> off')
  })

  test('writes lists as nested lists with Figma markers and the spacing after each paragraph', () => {
    const { html } = text({
      text: 'Intro\nOne\nNested\nTwo\nDot',
      paragraphSpacing: 12,
      listSpacing: 4,
      textParagraphs: [
        PLAIN,
        { listType: 'ORDERED', indentation: 1 },
        { listType: 'ORDERED', indentation: 2 },
        { listType: 'ORDERED', indentation: 1 },
        { listType: 'UNORDERED', indentation: 1 }
      ]
    })
    expect(html).toStartWith('<div ')
    expect(html).toContain('<p style="margin-top: 0px; margin-bottom: 12px">Intro</p>')
    expect(html).toContain(
      '<ol style="margin-top: 0px; margin-bottom: 0px; padding-inline-start: 24px; list-style-type: decimal"><li>One' +
        '<ol style="margin-top: 4px; margin-bottom: 0px; padding-inline-start: 24px; list-style-type: lower-alpha">' +
        '<li style="margin-bottom: 4px">Nested</li></ol></li><li style="margin-bottom: 4px">Two</li></ol>'
    )
    expect(html).toContain('list-style-type: disc"><li>Dot</li></ul>')
  })

  test('writes a checklist as a task list, each item after a checkbox ticked as it is', () => {
    const { html } = text({
      text: 'Pay\nShip',
      textParagraphs: [
        { listType: 'CHECKLIST', indentation: 1 },
        { listType: 'CHECKLIST', indentation: 1, checked: true }
      ]
    })
    expect(html).toContain('list-style-type: none"><li><input type="checkbox" disabled')
    expect(html).toMatch(/<input type="checkbox" disabled checked[^>]*>Ship<\/li>/)
  })

  test('gives an empty paragraph a line break, and a first-line indent to plain paragraphs', () => {
    const { html } = text({ text: 'One\n\nTwo', paragraphIndent: 8 })
    expect(html).toContain('text-indent: 8px">One</p>')
    expect(html).toContain('text-indent: 8px"><br></p>')
  })

  test('keeps text without lists or spacing in one element', () => {
    const { html } = text({ text: 'One\nTwo' })
    expect(html).toStartWith('<span ')
    expect(html).toContain('>One\nTwo</span>')
  })

  describe('in indented markup, where whitespace inside a text would show', () => {
    test('keeps runs that cover the text together', () => {
      const { document } = text({
        text: 'Hello world',
        styleRuns: [
          { start: 0, length: 6, style: { fontWeight: 700 } },
          { start: 6, length: 5, style: { fills: [RED] } }
        ]
      })
      expect(serializeHTML(document, { indent: true })).toEndWith(
        '><span style="font-weight: 700">Hello </span><span style="color: #FF0000">world</span></span>'
      )
    })

    test('keeps paragraphs, lists, and the lists in their items together', () => {
      const { document } = text({
        text: 'Intro\nOne\nNested',
        textParagraphs: [
          PLAIN,
          { listType: 'ORDERED', indentation: 1 },
          { listType: 'ORDERED', indentation: 2 }
        ]
      })
      const html = serializeHTML(document, { indent: true })
      expect(html).toContain('>Intro</p><ol ')
      expect(html).not.toContain('\n')
    })

    test('keeps the runs of a text limited to one line together, which is `nowrap`', () => {
      const { document } = text({
        text: 'Hello world',
        maxLines: 1,
        styleRuns: [
          { start: 0, length: 6, style: { fontWeight: 700 } },
          { start: 6, length: 5, style: { fills: [RED] } }
        ]
      })
      const html = serializeHTML(document, { indent: true })
      // A line break between the runs would be drawn as a space there.
      expect(html).toContain('white-space: nowrap')
      expect(html).not.toContain('\n')
    })
  })

  test('writes Tailwind spans and blocks, and a div around blocks', () => {
    const { graph, node } = text({
      text: 'Bold\nItem',
      styleRuns: [{ start: 0, length: 4, style: { fontWeight: 700 } }],
      textParagraphs: [PLAIN, { listType: 'UNORDERED', indentation: 1 }]
    })
    const jsx = sceneNodesToTailwindJSX(graph, [node.id])
    expect(jsx).toStartWith('<div ')
    expect(jsx).toContain('<span className="font-bold">Bold</span>')
    expect(jsx).toContain('<ul className="mt-0 mb-0 ps-6 list-disc">')
  })

  test('lists spans and blocks as elements without a layer, for the Code tab to skip', () => {
    const { graph, node } = text({
      text: 'Bold\nItem',
      styleRuns: [{ start: 0, length: 4, style: { fontWeight: 700 } }],
      textParagraphs: [PLAIN, { listType: 'UNORDERED', indentation: 1 }]
    })
    const { code, layerIds } = sceneNodesToTailwindJSXWithLayers(graph, [node.id])
    // The text, its paragraph and span, then the list and its item.
    expect(layerIds).toEqual([node.id, null, null, null, null])
    expect(code.match(/<(?!\/)[A-Za-z]/g)).toHaveLength(layerIds.length)
  })

  test('writes a range in its own case as text-transform', () => {
    const { html } = text({
      text: 'loud quiet',
      textCase: 'UPPER',
      styleRuns: [{ start: 5, length: 5, style: { textCase: 'ORIGINAL' } }]
    })
    expect(html).toContain('text-transform: uppercase')
    expect(html).toContain('loud <span style="text-transform: none">quiet</span>')
  })

  test('writes small caps as a font variant, a range of them on its span', () => {
    const { html } = text({
      text: 'small CAPS',
      textCase: 'SMALL_CAPS',
      styleRuns: [{ start: 6, length: 4, style: { textCase: 'SMALL_CAPS_FORCED' } }]
    })
    expect(html).toContain('font-variant-caps: small-caps')
    expect(html).not.toContain('text-transform')
    expect(html).toContain('small <span style="font-variant-caps: all-small-caps">CAPS</span>')
  })

  test('writes linked characters as a link in the look of the text around it', () => {
    const { graph, node, html } = text({
      text: 'Read the docs now',
      styleRuns: [
        {
          start: 9,
          length: 4,
          style: { hyperlink: { type: 'URL', value: 'https://openpencil.dev/docs' } }
        },
        {
          start: 14,
          length: 3,
          style: { hyperlink: { type: 'URL', value: `${SCRIPT_SCHEME}alert(1)` } }
        }
      ]
    })
    expect(html).toContain(
      'Read the <a href="https://openpencil.dev/docs" style="color: inherit; text-decoration-line: none">docs</a> now'
    )
    expect(html).not.toContain(SCRIPT_SCHEME)
    const jsx = sceneNodesToTailwindJSX(graph, [node.id])
    expect(jsx).toContain(
      '<a href="https://openpencil.dev/docs" className="text-inherit no-underline">docs</a>'
    )
  })
})

describe('letter-spaced text export', () => {
  const style = (props: Parameters<SceneGraph['createNode']>[2], graph = new SceneGraph()) => {
    const node = graph.createNode('TEXT', graph.getPages()[0].id, {
      text: 'Hold',
      fontFamily: 'Inter',
      fontSize: 16,
      width: 200,
      height: 40,
      ...props
    })
    const [element] = sceneNodeToDesignDocument(graph, node.id, { tokens: true }).children
    if (element?.type !== 'element') throw new Error('Expected an element')
    return element.inlineStyle
  }

  // CSS spaces the last letter too, while the canvas fits and aligns lines by their glyphs.
  test('widens a fixed box by the spacing and takes it back with a margin', () => {
    expect(
      style({ letterSpacing: { value: 10, unit: 'PIXELS' }, textAutoResize: 'HEIGHT' })
    ).toMatchObject({ width: 'calc(200px + 10px)', 'margin-right': '-10px' })
    expect(
      style({ letterSpacing: { value: -5, unit: 'PERCENT' }, textAutoResize: 'NONE' })
    ).toMatchObject({ width: 'calc(200px + -0.05em)', 'margin-right': '0.05em' })
  })

  test('gives auto-width text only the margin', () => {
    const css = style({
      letterSpacing: { value: 10, unit: 'PERCENT' },
      textAutoResize: 'WIDTH_AND_HEIGHT'
    })
    expect(css).not.toHaveProperty('width')
    expect(css?.['margin-right']).toBe('-0.1em')
  })

  test('takes a spacing written as a token back by the token', () => {
    const spacing = 'var(--tracking-wide)'
    expect(letterSpacingRoomCSS({ value: 2, unit: 'PIXELS' }, spacing, { width: '200px' })).toEqual(
      {
        width: `calc(200px + ${spacing})`,
        'margin-right': `calc(-1 * ${spacing})`
      }
    )
  })

  test('widens the limits on the width by the spacing too', () => {
    expect(
      letterSpacingRoomCSS({ value: 2, unit: 'PIXELS' }, '2px', {
        width: '100px',
        'max-width': '100px',
        'min-width': '50px'
      })
    ).toEqual({
      width: 'calc(100px + 2px)',
      'max-width': 'calc(100px + 2px)',
      'min-width': 'calc(50px + 2px)',
      'margin-right': '-2px'
    })
  })

  test('makes room for the spacing every character has, from its runs or the layer', () => {
    const spaced = { value: 10, unit: 'PIXELS' } as const
    const unspaced = { value: 0, unit: 'PIXELS' } as const
    // Runs that take the layer's spacing off every character leave no spacing to make room for.
    expect(
      style({
        letterSpacing: spaced,
        textAutoResize: 'HEIGHT',
        styleRuns: [{ start: 0, length: 4, style: { letterSpacing: unspaced } }]
      })
    ).not.toHaveProperty('margin-right')
    // Characters that differ leave the box as the layer sets it.
    expect(
      style({
        letterSpacing: spaced,
        textAutoResize: 'HEIGHT',
        styleRuns: [{ start: 2, length: 2, style: { letterSpacing: unspaced } }]
      })
    ).toMatchObject({ width: '200px' })
    // Runs that space every character alike take their own spacing back.
    expect(
      style({
        textAutoResize: 'HEIGHT',
        styleRuns: [{ start: 0, length: 4, style: { letterSpacing: spaced } }]
      })
    ).toMatchObject({ width: 'calc(200px + 10px)', 'margin-right': '-10px' })
  })

  test('resolves percent spacing at the font size its runs set', () => {
    // Each character is 32px and spaced 10% of that, 3.2px, which `em` on the box would not give.
    const props: Partial<SceneNode> = {
      text: 'Hold',
      letterSpacing: { value: 10, unit: 'PERCENT' },
      textAutoResize: 'HEIGHT',
      styleRuns: [{ start: 0, length: 4, style: { fontSize: 32 } }]
    }
    expect(style(props)).toMatchObject({
      width: 'calc(200px + 3.2px)',
      'margin-right': '-3.2px'
    })
    // The span spaces its letters at its own size, not the 1.6px CSS would inherit.
    expect(text(props).html).toContain(
      '<span style="font-size: 32px; letter-spacing: 0.1em">Hold</span>'
    )
  })

  test('makes no room in text with no characters', () => {
    const css = style({
      text: '',
      letterSpacing: { value: 10, unit: 'PIXELS' },
      textAutoResize: 'WIDTH_AND_HEIGHT'
    })
    expect(css?.['letter-spacing']).toBe('10px')
    expect(css).not.toHaveProperty('margin-right')
  })

  test('leaves unspaced text as it is', () => {
    expect(style({ textAutoResize: 'HEIGHT' })).not.toHaveProperty('margin-right')
  })
})

describe('text alignment export', () => {
  // Alignment names a side whatever the direction, so right-to-left text aligned left says so:
  // a browser starts it at the right otherwise.
  test.each([
    { textDirection: 'LTR', textAlignHorizontal: 'LEFT', css: undefined },
    { textDirection: 'RTL', textAlignHorizontal: 'LEFT', css: 'left' },
    { textDirection: 'RTL', textAlignHorizontal: 'RIGHT', css: 'right' },
    { textDirection: 'LTR', textAlignHorizontal: 'JUSTIFIED', css: 'justify' }
  ] as const)(
    'writes $textDirection text aligned $textAlignHorizontal as text-align $css',
    ({ textDirection, textAlignHorizontal, css }) => {
      const { html } = text({ text: 'Hello', textDirection, textAlignHorizontal })
      if (css) expect(html).toContain(`text-align: ${css}`)
      else expect(html).not.toContain('text-align')
    }
  )

  // Width and text-align apply only to a box that holds lines, which an inline span is not.
  test('gives text on the canvas a box for its width and alignment', () => {
    const { html } = text({ text: 'Hello', textAlignHorizontal: 'RIGHT' })
    expect(html).toContain('display: inline-block')
    expect(html).toContain('width: 200px')
    expect(html).toContain('text-align: right')
  })

  test('leaves text in a frame to the frame layout', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 300, height: 100 })
    graph.createNode('TEXT', frame.id, { text: 'Hello', width: 200, height: 40 })
    const html = serializeHTML(
      sceneNodeToDesignDocument(graph, frame.id, { includeSourceIds: false })
    )
    expect(html).toContain('position: absolute')
    expect(html).not.toContain('inline-block')
  })

  // A frame that flows right to left exports `direction: rtl`, which its text would inherit.
  test('keeps left-to-right text in a right-to-left frame left to right', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 300,
      height: 100,
      layoutMode: 'HORIZONTAL',
      layoutDirection: 'RTL'
    })
    graph.createNode('TEXT', frame.id, {
      text: 'Hello',
      fontFamily: 'Inter',
      fontSize: 16,
      width: 200,
      height: 40
    })
    const html = serializeHTML(
      sceneNodeToDesignDocument(graph, frame.id, { includeSourceIds: false })
    )
    expect(html).toContain('direction: rtl')
    expect(html).toContain('direction: ltr')
    expect(html).not.toContain('text-align')
  })
})

describe('font family names', () => {
  test('are quoted, so CSS reads each back as the name it is', () => {
    const names = [
      'Inter',
      'Open Sans',
      '8bit Wonder',
      'Foo; color: red',
      'serif',
      "O'Reilly",
      'A\\B',
      'Éclair'
    ]
    expect(names.map(cssFontFamily)).toEqual([
      "'Inter'",
      "'Open Sans'",
      "'8bit Wonder'",
      "'Foo; color: red'",
      "'serif'",
      '"O\'Reilly"',
      "'A\\\\B'",
      "'Éclair'"
    ])
    for (const name of names) expect(parseCSSFontFamily(cssFontFamily(name))).toBe(name)
  })
  test.each(['Open Sans', 'Éclair', '日本 語', "O'Reilly"])(
    'keeps %s through the Tailwind class a layer takes',
    async (fontFamily) => {
      const classes = serializeTailwindClasses({
        type: 'element',
        tagName: 'p',
        attrs: {},
        inlineStyle: { 'font-family': cssFontFamily(fontFamily) },
        children: []
      })
      const css = await compileTailwindCSS(classes ?? '', {
        css: '@import "tailwindcss/utilities";'
      })
      const families: (string | null)[] = []
      walk(parse(css, { parseValue: false }), (rule) => {
        if (rule.type === 'Declaration' && rule.property === 'font-family')
          families.push(parseCSSFontFamily(generate(rule.value)))
      })
      expect(families).toEqual([fontFamily])
    }
  )
})
