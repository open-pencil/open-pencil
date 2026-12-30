import { normalizedFilename } from '#lint/support/context.ts'
import { defineRule } from '@oxlint/plugins'
import type { ESTree } from '@oxlint/plugins'

/** Where the helpers live, and tests, which may spell out what they check. */
function exempt(file: string): boolean {
  return file.includes('/packages/std/') || file.includes('/tests/')
}

type Text = (node: ESTree.Node) => string

function isErrorCheck(node: ESTree.Node): node is ESTree.BinaryExpression {
  return (
    node.type === 'BinaryExpression' &&
    node.operator === 'instanceof' &&
    node.right.type === 'Identifier' &&
    node.right.name === 'Error'
  )
}

function isStringOf(node: ESTree.Node, text: Text, value: string) {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'Identifier' &&
    node.callee.name === 'String' &&
    node.arguments.length === 1 &&
    text(node.arguments[0]) === value
  )
}

function isMember(node: ESTree.Node, name: string): node is ESTree.MemberExpression {
  return (
    node.type === 'MemberExpression' &&
    !node.computed &&
    node.property.type === 'Identifier' &&
    node.property.name === name
  )
}

function isNumber(node: ESTree.Node | undefined, value: number): boolean {
  return node?.type === 'Literal' && node.value === value
}

function isString(node: ESTree.Node | undefined, value: string): boolean {
  return node?.type === 'Literal' && node.value === value
}

/**
 * Whether `name` is the parameter of a callback that maps over bytes, as in
 * `bytes.map((byte) => …)` or `Array.from(bytes, (byte) => …)`, so formatting one number is not
 * mistaken for converting bytes.
 */
function mapsBytes(node: ESTree.Node, name: string): boolean {
  let current: ESTree.Node | null = node.parent
  while (
    current &&
    current.type !== 'ArrowFunctionExpression' &&
    current.type !== 'FunctionExpression'
  ) {
    current = current.parent
  }
  if (!current) return false
  const [param] = current.params
  if (param?.type !== 'Identifier' || param.name !== name) return false
  const call = current.parent
  if (call?.type !== 'CallExpression' || !call.arguments.includes(current)) return false
  const { callee } = call
  if (callee.type !== 'MemberExpression' || callee.computed) return false
  if (callee.property.type !== 'Identifier') return false
  if (callee.property.name === 'map') return true
  return (
    callee.property.name === 'from' &&
    callee.object.type === 'Identifier' &&
    callee.object.name === 'Array'
  )
}

/** The operands of an `&&` chain, in order. */
function conjuncts(node: ESTree.Expression): ESTree.Expression[] {
  return node.type === 'LogicalExpression' && node.operator === '&&'
    ? [...conjuncts(node.left), ...conjuncts(node.right)]
    : [node]
}

/** The value an operand finds to be an object, as `typeof value === 'object'`. */
function objectChecked(node: ESTree.Expression, text: Text): string | null {
  if (node.type !== 'BinaryExpression' || node.operator !== '===') return null
  const { left, right } = node
  if (left.type !== 'UnaryExpression' || left.operator !== 'typeof') return null
  return isString(right, 'object') ? text(left.argument) : null
}

/** Whether an operand rules out null: `value !== null`, `value`, or `!!value`. */
function rulesOutNull(node: ESTree.Expression, text: Text, value: string): boolean {
  if (node.type === 'BinaryExpression') {
    return (
      node.operator === '!==' &&
      text(node.left) === value &&
      node.right.type === 'Literal' &&
      node.right.raw === 'null'
    )
  }
  const written = text(node)
  return written === value || written === `!!${value}`
}

/** Whether an operand is `!Array.isArray(value)`. */
function rulesOutArray(node: ESTree.Expression, text: Text, value: string): boolean {
  if (node.type !== 'UnaryExpression' || node.operator !== '!') return false
  const call = node.argument
  return (
    call.type === 'CallExpression' &&
    isMember(call.callee, 'isArray') &&
    ['Array', 'globalThis.Array'].includes(text(call.callee.object)) &&
    call.arguments.length === 1 &&
    text(call.arguments[0]) === value
  )
}

/** Whether an `&&` chain checks one value for an object, null, and an array, in any order. */
function checksRecord(node: ESTree.LogicalExpression, text: Text): boolean {
  const parts = conjuncts(node)
  return parts.some((part) => {
    const value = objectChecked(part, text)
    return (
      value !== null &&
      parts.some((other) => rulesOutNull(other, text, value)) &&
      parts.some((other) => rulesOutArray(other, text, value))
    )
  })
}

/**
 * Require the shared helpers over writing them inline: `errorMessage`, `toError`, and
 * `isAbortError` from `@open-pencil/std/errors`, `isRecord` from `@open-pencil/std/records`, and
 * `bytesToHex` from `@noble/hashes/utils.js`.
 */
export const noHandRolledStdHelpers = defineRule({
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow inline copies of errorMessage, toError, isAbortError, isRecord, and bytesToHex; import the shared helpers.'
    },
    messages: {
      errorMessage: 'Use errorMessage(error) from @open-pencil/std/errors.',
      toError: 'Use toError(error) from @open-pencil/std/errors.',
      isAbortError: 'Use isAbortError(error) from @open-pencil/std/errors.',
      isRecord: 'Use isRecord(value) from @open-pencil/std/records.',
      bytesToHex: 'Use bytesToHex(bytes) from @noble/hashes/utils.js.'
    }
  },
  create(context) {
    if (exempt(normalizedFilename(context))) return {}
    const text = (node: ESTree.Node) => context.sourceCode.getText(node)
    return {
      ConditionalExpression(node) {
        if (!isErrorCheck(node.test)) return
        const value = text(node.test.left)
        const { consequent, alternate } = node
        if (isMember(consequent, 'message') && text(consequent.object) === value) {
          if (isStringOf(alternate, text, value))
            context.report({ node, messageId: 'errorMessage' })
          return
        }
        if (
          text(consequent) === value &&
          alternate.type === 'NewExpression' &&
          alternate.callee.type === 'Identifier' &&
          alternate.callee.name === 'Error' &&
          alternate.arguments.length === 1 &&
          isStringOf(alternate.arguments[0], text, value)
        ) {
          context.report({ node, messageId: 'toError' })
        }
      },
      BinaryExpression(node) {
        if (node.operator !== '===' && node.operator !== '!==') return
        const sides = [node.left, node.right]
        const named = sides.some((side) => isMember(side, 'name'))
        const abort = sides.some((side) => side.type === 'Literal' && side.value === 'AbortError')
        if (named && abort) context.report({ node, messageId: 'isAbortError' })
      },
      LogicalExpression(node) {
        // The outermost chain holds every operand, so an inner one is not looked at again.
        const { parent } = node
        if (parent.type === 'LogicalExpression' && parent.operator === '&&') return
        if (checksRecord(node, text)) context.report({ node, messageId: 'isRecord' })
      },
      CallExpression(node) {
        if (!isMember(node.callee, 'padStart')) return
        if (!isNumber(node.arguments[0], 2) || !isString(node.arguments[1], '0')) return
        const padded = node.callee.object
        if (padded.type !== 'CallExpression' || !isMember(padded.callee, 'toString')) return
        if (!isNumber(padded.arguments[0], 16)) return
        const byte = padded.callee.object
        if (byte.type === 'Identifier' && mapsBytes(node, byte.name)) {
          context.report({ node, messageId: 'bytesToHex' })
        }
      }
    }
  }
})
