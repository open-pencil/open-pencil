import { describe, expect, test } from 'bun:test'

import { es, vue } from '#emit/index'
import { decodeHTML } from 'entities'
import { createSSRApp } from 'vue'
import { parse } from 'vue/compiler-sfc'
import { renderToString } from 'vue/server-renderer'

/** Renders printed markup with Vue's own template compiler and server renderer. */
async function render(node: vue.VueNode, data: Record<string, unknown> = {}): Promise<string> {
  const app = createSSRApp({ template: vue.printTemplate(node), data: () => data })
  return renderToString(app)
}

/** The text rendered markup shows, without its tags and entities. */
const shownText = (html: string) => decodeHTML(html.replace(/<[^>]*>/g, ''))

describe('Vue templates', () => {
  test.each(['{{ evil }}', '<b>bold</b>', 'Fish &amp; chips', 'a { b } c'])(
    'keep text %p as written',
    async (value) => {
      const html = await render(vue.element('p', [], [vue.text(value)]), { evil: 'injected' })
      const escaped = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      expect(html).toBe(`<p>${escaped}</p>`)
    }
  )

  test.each([
    'one\ntwo',
    'one  two',
    'one\ttwo',
    'one\r\ntwo',
    'one\ftwo',
    '  padded  ',
    ' ',
    '\n',
    `it's  "quoted"`,
    'back\\slash\\n  x',
    'a }}  {{ evil }}',
    '&nbsp;\n&amp;amp; <b>bold</b>',
    '</template>\n</script>'
  ])('keep the white space of text %j, which Vue condenses in a template', async (value) => {
    const alone = vue.element('p', [], [vue.text(value)])
    expect(shownText(await render(alone, { evil: 'injected' }))).toBe(value)
    const between = vue.element('p', [], [vue.element('b'), vue.text(value), vue.element('b')])
    expect(shownText(await render(between, { evil: 'injected' }))).toBe(value)
  })

  test('keep the white space that neighbouring texts make together', async () => {
    const node = vue.element('p', [], [vue.text('one '), vue.text(' two'), vue.element('b')])
    expect(shownText(await render(node))).toBe('one  two')
  })

  test('write a text as a string only where Vue would condense it', () => {
    const print = (value: string) => vue.printTemplate(vue.element('p', [], [vue.text(value)]))
    expect(print(' one two ')).toBe('<p> one two </p>')
    expect(print('one\ntwo')).toBe(String.raw`<p>{{ 'one\ntwo' }}</p>`)
    // An editor pairs a component's tags with its layers, so a text's own must not read as one.
    expect(print('<b>\n')).toBe(String.raw`<p>{{ '\x3Cb>\n' }}</p>`)
  })

  test('fills a component’s named slot from a template', async () => {
    const node = vue.element(
      'Card',
      [],
      [vue.element('template', [vue.slotTarget('icon')], [vue.element('i')])]
    )
    expect(vue.printTemplate(node)).toBe(
      '<Card>\n  <template #icon>\n    <i />\n  </template>\n</Card>'
    )
    const app = createSSRApp({
      components: { Card: { template: '<b><slot name="icon">none</slot></b>' } },
      template: vue.printTemplate(node)
    })
    // Vue marks the slot's fragment with comments around what fills it.
    expect(await renderToString(app)).toBe('<b><!--[--><i></i><!--]--></b>')
  })

  test('interpolate an expression, keeping text beside it as written', async () => {
    const node = vue.element(
      'p',
      [],
      [vue.text('Hi, {name} '), vue.interpolation(es.identifier('name'))]
    )
    expect(vue.printTemplate(node)).toBe('<p>Hi, &#123;name} {{ name }}</p>')
    expect(await render(node, { name: '<b>Ada</b>' })).toBe(
      '<p>Hi, {name} &lt;b&gt;Ada&lt;/b&gt;</p>'
    )
  })

  test('refuse an interpolation the template would end early', () => {
    const node = vue.element('p', [], [vue.interpolation(es.string('}}'))])
    expect(() => vue.printTemplate(node)).toThrow('}}')
  })

  test('keep attribute values with quotes and entities as written', async () => {
    const value = 'say "hi" &amp; leave'
    const html = await render(vue.element('div', [vue.attribute('title', value)]))
    expect(html).toBe('<div title="say &quot;hi&quot; &amp;amp; leave"></div>')
  })

  test('bind expressions, including string literals with quotes', async () => {
    const node = vue.element('div', [
      vue.bound('data-size', es.identifier('size')),
      vue.bound('title', es.string('a "quoted" title'))
    ])
    expect(vue.printTemplate(node)).toBe(
      `<div :data-size="size" :title="'a &quot;quoted&quot; title'" />`
    )
    expect(await render(node, { size: 'Large' })).toBe(
      '<div data-size="Large" title="a &quot;quoted&quot; title"></div>'
    )
  })

  test('print v-model with and without an argument', () => {
    const node = vue.element('Toggle', [
      vue.model(es.identifier('pressed')),
      vue.model(es.identifier('open'), 'open')
    ])
    expect(vue.printTemplate(node)).toBe('<Toggle v-model="pressed" v-model:open="open" />')
  })

  test('print a component with script setup, nested template, and scoped style', () => {
    const script = es.parseModule("import { SwitchRoot } from 'reka-ui'")
    const template = vue.element(
      'SwitchRoot',
      [vue.attribute('class', 'switch')],
      [vue.element('span', [], [vue.text('On')])]
    )
    expect(vue.printComponent({ script, template, style: '.switch { width: 40px; }' })).toBe(
      [
        '<script setup lang="ts">',
        "import { SwitchRoot } from 'reka-ui';",
        '</script>',
        '',
        '<template>',
        '  <SwitchRoot class="switch">',
        '    <span>On</span>',
        '  </SwitchRoot>',
        '</template>',
        '',
        '<style scoped>',
        '.switch { width: 40px; }',
        '</style>',
        ''
      ].join('\n')
    )
  })

  test('keep text next to elements without adding a space', async () => {
    const node = vue.element(
      'div',
      [],
      [vue.element('p', [], [vue.text('Hello'), vue.element('strong', [], [vue.text('!')])])]
    )
    expect(await render(node)).toBe('<div><p>Hello<strong>!</strong></p></div>')
  })

  test('keep closing tags in script strings and style values inside their blocks', () => {
    const script = es.fill(es.parseModule('const label = $label'), {
      $label: es.string('</script> and </STYLE>')
    })
    const source = vue.printComponent({
      script,
      template: vue.element('div'),
      style: '.label::after { content: "</style>"; }'
    })
    const { descriptor, errors } = parse(source)
    expect(errors).toEqual([])
    expect(descriptor.scriptSetup?.content).toContain('<\\/script> and <\\/STYLE>')
    expect(descriptor.styles.map((style) => style.content.trim())).toEqual([
      '.label::after { content: "<\\/style>"; }'
    ])
    expect(descriptor.template?.content.trim()).toBe('<div />')
  })

  test('leave out the script block when there is nothing to import or declare', () => {
    const source = vue.printComponent({
      script: es.parseModule(''),
      template: vue.element('div')
    })
    expect(parse(source).descriptor.scriptSetup).toBeNull()
  })

  test('list the elements a component opens, in order, the blocks as null', () => {
    const thumb = vue.element('SwitchThumb')
    const root = vue.element('SwitchRoot', [], [thumb])
    const sfc = { script: es.parseModule('const on = true'), template: root, style: '.a {}' }
    const source = vue.printComponent(sfc)

    const elements = vue.componentElements(sfc)
    expect(elements).toEqual([null, null, root, thumb, null])
    // One for each tag the source opens: script, template, the template's own, and style.
    expect(source.match(/<[A-Za-z]/g)).toHaveLength(elements.length)
    expect(vue.componentElements({ ...sfc, script: es.parseModule(''), style: undefined })).toEqual(
      [null, root, thumb]
    )
  })
})

describe('conditional elements', () => {
  test('render with v-if, the condition escaped as an attribute', () => {
    const node = vue.element('span', [
      vue.renderIf(es.parseExpression('showIcon && size !== "small"'))
    ])
    expect(vue.printTemplate(node)).toBe(`<span v-if="showIcon &amp;&amp; size !== 'small'" />`)
  })
})

describe('spread attributes', () => {
  test('bind an object with v-bind, before the attributes that override it', () => {
    const node = vue.element('input', [
      vue.spread(es.parseExpression('{ ...$attrs, class: undefined }')),
      vue.attribute('class', 'field')
    ])
    expect(vue.printTemplate(node)).toBe(
      '<input v-bind="({ ...$attrs, class: undefined })" class="field" />'
    )
  })
})
