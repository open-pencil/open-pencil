import { beforeAll, expect, setDefaultTimeout, test } from 'bun:test'

import { open } from '#core-tests/helpers/fig/archive'
import {
  definitionsOf,
  guidOf,
  KIT_PROPERTY,
  kitStyleArchive,
  type SavedCopy,
  savedCopies,
  setRecord,
  specsOf,
  variantRecords,
  wideBooleanArchive
} from '#core-tests/helpers/fig/component-sets'

import { buildFigmaClipboardHTML } from '@open-pencil/core/clipboard'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { expectDefined } from '@open-pencil/test-support/assert'

setDefaultTimeout(60_000)

beforeAll(async () => {
  await initCodec()
})

/** The records of an unedited set copied from the file `bytes` opens. */
async function copiedSet(bytes: Uint8Array) {
  const graph = await open(bytes)
  const set = expectDefined(
    [...graph.nodes.values()].find((node) => node.type === 'COMPONENT_SET'),
    'set'
  )
  const html = expectDefined(await buildFigmaClipboardHTML([set], graph), 'clipboard HTML')
  return expectDefined(await parseFigmaClipboard(html), 'clipboard').nodes
}

// Figma gives properties GUIDs past 31 bits and reads them from a paste, so a copy keeps them:
// the set's saved definitions name a property by the GUID its variants name it by.
test('a copied set keeps a variant property’s GUID past 31 bits, which its variants name', async () => {
  const records = await copiedSet(await kitStyleArchive())
  const set = setRecord(records)
  expect(definitionsOf(set).map((definition) => guidOf(definition.id))).toEqual([
    guidOf(KIT_PROPERTY)
  ])
  const specs = variantRecords(records, set).flatMap((variant) =>
    specsOf(variant).map((spec) => guidOf(spec.propDefId))
  )
  expect(specs).toEqual([guidOf(KIT_PROPERTY), guidOf(KIT_PROPERTY)])
})

test('a copied set keeps a boolean’s GUID past 31 bits, which its variants’ copies link to', async () => {
  const records = await copiedSet(await wideBooleanArchive())
  const set = setRecord(records)
  const boolean = definitionsOf(set).find((definition) => definition.type === 'BOOL')
  expect(guidOf(boolean?.id)).toBe(guidOf(KIT_PROPERTY))
  const parents = variantRecords(records, set).flatMap((variant) =>
    ((variant.componentPropDefs ?? []) as SavedCopy[]).map((copy) => guidOf(copy.parentPropDefId))
  )
  expect(parents).toEqual([guidOf(KIT_PROPERTY), guidOf(KIT_PROPERTY)])
  // Each variant's dot binds its own copy.
  for (const { copies, dot } of savedCopies(records)) expect(dot).toBe(copies['Show dot'])
})
