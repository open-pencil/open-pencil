import { staticMemberName } from '#oxlint-plugin/support/ast'
import { defineRule } from '@oxlint/plugins'
import type { ESTree } from '@oxlint/plugins'

/** Methods whose locale argument, at this index, falls back to the machine's locale. */
const LOCALE_METHODS = new Map([
  ['localeCompare', 1],
  ['toLocaleUpperCase', 0],
  ['toLocaleLowerCase', 0],
  ['toLocaleString', 0],
  ['toLocaleDateString', 0],
  ['toLocaleTimeString', 0]
])

/** `Intl` constructors whose first argument, the locale, falls back to the machine's locale. */
const INTL_CONSTRUCTORS = new Set([
  'Collator',
  'DateTimeFormat',
  'DisplayNames',
  'DurationFormat',
  'ListFormat',
  'NumberFormat',
  'PluralRules',
  'RelativeTimeFormat',
  'Segmenter'
])

/**
 * Whether the argument at `index` is missing or `undefined`, which leaves the locale to the
 * machine. A spread at or before it may supply the locale, so it counts as given.
 */
function isMissing(args: readonly ESTree.Argument[], index: number): boolean {
  if (args.slice(0, index + 1).some((arg) => arg.type === 'SpreadElement')) return false
  const node = args[index]
  return node === undefined || (node.type === 'Identifier' && node.name === 'undefined')
}

function isIntlConstructor(callee: ESTree.Expression | ESTree.Super): boolean {
  if (callee.type !== 'MemberExpression') return false
  const name = staticMemberName(callee)
  return (
    callee.object.type === 'Identifier' &&
    callee.object.name === 'Intl' &&
    name !== null &&
    INTL_CONSTRUCTORS.has(name)
  )
}

/**
 * Require an explicit locale where one changes the result: without it, sorting, casing, and
 * formatting follow the machine's locale, so the same input gives different output on different
 * computers (Turkish upper-cases `i` to `İ`, Danish sorts `aa` after `z`).
 */
export const noImplicitLocaleRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require a locale for localeCompare, toLocale*Case, toLocale*String, and Intl constructors.'
    },
    messages: {
      implicitLocale:
        "Pass a locale: without one the result follows the machine's locale. Use the user's chosen locale for text people read; for data, compare code units and use toUpperCase/toLowerCase."
    }
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee } = node
        if (isIntlConstructor(callee)) {
          if (isMissing(node.arguments, 0)) context.report({ node, messageId: 'implicitLocale' })
          return
        }
        if (callee.type !== 'MemberExpression') return
        const name = staticMemberName(callee)
        const index = name === null ? undefined : LOCALE_METHODS.get(name)
        if (index !== undefined && isMissing(node.arguments, index))
          context.report({ node, messageId: 'implicitLocale' })
      },
      NewExpression(node) {
        if (isIntlConstructor(node.callee) && isMissing(node.arguments, 0))
          context.report({ node, messageId: 'implicitLocale' })
      }
    }
  }
})
