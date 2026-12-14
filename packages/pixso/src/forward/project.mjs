// FIG wire records are projected against a caller-supplied Kiwi type dictionary.
// This module never reads a reference design or infers wire types from one.
import { ok, strictEqual } from 'node:assert/strict'

import { figInterchange } from '@open-pencil/fig/instance-overrides'
import { guidToString as id } from '@open-pencil/kiwi/fig/guid'
import { computeImageHash } from '@open-pencil/scene-graph/images'

import { indexDefaultSlotOwners } from './projection/bindings.mjs'
import { projectGeometry } from './projection/geometry.mjs'
import { createRecordProjector } from './projection/records.mjs'

const version = { app_version: 'v3.0.10.1', kiwi_version: 'v10.04' }
const fileVersion = 'v3.0.10.2'

function members(src) {
  const result = new Map([['VERSION', new TextEncoder().encode(JSON.stringify(version))]])
  for (const [key, bytes] of src.images) {
    strictEqual(computeImageHash(bytes), key, 'image identity mismatch')
    const name = key + '.png' // Pixso stores even JPEG payloads under their hash.png
    ok(!result.has(name), 'duplicate media member')
    result.set(name, bytes)
  }
  if (src.thumbnailPNG)
    result.set(computeImageHash(src.thumbnailPNG) + '.thumb.png', src.thumbnailPNG)
  return result
}

function styleLinks(byId, nodes) {
  const styleIndex = figInterchange.createResourceResolver(nodes.filter((n) => n.styleType))
  return (key, ref, styleType, owner) => {
    if (ref.guid && ['0:0', '4294967295:4294967295'].includes(id(ref.guid))) return ref.guid
    ok(!!ref.guid !== !!ref.assetRef, 'ambiguous style address')
    const ids = styleIndex.candidates(ref)
    const style = byId.get(ids[0])
    ok(
      ids.length === 1 && style?.styleType === styleType,
      `ambiguous or missing ${key} at ${owner}`
    )
    return style.guid
  }
}

function auditProjection(pathStats, review) {
  const audit = { mapped: {}, limitations: {}, errors: {}, examples: {}, pathStats }
  const count = (counts, key) => {
    counts[key] = (counts[key] ?? 0) + 1
  }
  function forOwner(owner) {
    function note(type, label) {
      count(audit[type], label)
      if (!Object.hasOwn(audit.examples, label)) audit.examples[label] = owner
      if (type === 'errors' && !review) throw new Error(`${label} at ${owner}`)
    }
    return {
      owner,
      limit: (key) => note('limitations', key),
      bad: (key) => note('errors', key),
      mapped: (key) => count(audit.mapped, key)
    }
  }
  return { audit, forOwner }
}

export function project(
  src,
  paths,
  { schemaBytes, table },
  { diagnostic = false, review = false, mappings = [] } = {}
) {
  const byId = new Map(src.nodeChanges.map((n) => [id(n.guid), n]))
  strictEqual(byId.size, src.nodeChanges.length)
  const doc = byId.get('0:0')
  strictEqual(doc?.type, 'DOCUMENT')
  const helperOwners = indexDefaultSlotOwners(byId, mappings)
  const link = styleLinks(byId, src.nodeChanges)
  const media = members(src)
  const geometry = projectGeometry(src.blobs)
  const { audit, forOwner } = auditProjection(paths.stats, review)
  const record = createRecordProjector(table, { paths, helperOwners, link, geometry })
  const pixsoNodes = []
  for (const node of src.nodeChanges) {
    const notes = forOwner(id(node.guid))
    if (node === doc) {
      notes.limit('root.document-metadata')
      continue
    }
    ok(node.parentIndex?.guid && byId.has(id(node.parentIndex.guid)), 'missing parent')
    pixsoNodes.push(record(table.definition('PixsoNode'), node, notes))
  }
  audit.blobs = geometry.stats()
  if (review) return { audit }
  if (!diagnostic && Object.keys(audit.limitations).some((k) => k !== 'root.document-metadata'))
    throw new Error('Unrepresented fields; review first')
  const message = {
    type: 'FIC_DOCUMENT',
    sessionID: 2,
    pixsoNodes,
    blobs: geometry.output,
    createVersion: fileVersion,
    lastOpenVersion: fileVersion,
    fileMeta: { fileSource: 'PixDoc', fontIncorrect: 'None' }
  }
  return {
    archive: { version, documentMember: 'document.pix', schemaBytes, message, members: media },
    audit
  }
}
