import { strict as assert } from 'node:assert'

import { figInterchange } from '@open-pencil/fig/instance-overrides'
import { guidToString as id } from '@open-pencil/kiwi/fig/guid'

const { createOccurrenceInterpreter, resolveOccurrencePath, findSegment, isRootGuid } =
  figInterchange
const key = (path) => path.map(id).join('/')
export function addresses(nodes) {
  const index = new Map(nodes.map((n) => [id(n.guid), n.guid]))
  assert.equal(index.size, nodes.length, 'duplicate layer')
  const interpreter = createOccurrenceInterpreter(nodes),
    actual = new WeakMap(),
    unresolved = [],
    diagnostics = []
  const stats = {
    owners: 0,
    override: 0,
    cache: 0,
    changed: { override: 0, cache: 0 },
    unresolved: { override: 0, cache: 0 }
  }
  for (const n of nodes) {
    if (n.type !== 'INSTANCE') continue
    const owner = id(n.guid)
    const note = (event) =>
      diagnostics.push({
        context: owner,
        owner: event.ownerId,
        path: key(event.path),
        reason: event.reason
      })
    const root = interpreter.instance(owner, {
      derivedBounds: false,
      onUnresolvedProperty: note,
      onUnresolvedAssignment: note
    })
    stats.owners++
    function visit(row, kind) {
      stats[kind]++
      const path = row.guidPath.guids
      assert.ok(path.length > 0)
      let target = root
      const result = []
      for (const g of path) {
        if (!result.length && isRootGuid(root, g)) result.push(index.get(root.mainComponentId))
        else {
          const child = findSegment(target, g)
          if (!child) {
            unresolved.push({
              owner,
              kind,
              path: key(path),
              at: result.length,
              fields: Object.keys(row).filter((k) => k !== 'guidPath')
            })
            stats.unresolved[kind]++
            return
          }
          target = child
          result.push(index.get(target.sourceId))
        }
      }
      assert.ok(result.every(Boolean), 'absent target')
      if (key(result) !== key(path)) {
        assert.equal(resolveOccurrencePath(root, result), target, 'alias changes target')
        actual.set(row, result)
        stats.changed[kind]++
      }
    }
    for (const row of n.symbolData?.symbolOverrides ?? []) visit(row, 'override')
    for (const row of n.derivedSymbolData ?? []) visit(row, 'cache')
  }
  return { stats, unresolved, diagnostics, address: (row) => actual.get(row) ?? row.guidPath.guids }
}
