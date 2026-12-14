// FIG wire records are projected against a caller-supplied Kiwi type dictionary.
// This module never reads a reference design or infers wire types from one.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'

import { figInterchange } from '@open-pencil/fig/instance-overrides'
import { variableConsumptionEntries, decodeVectorNetworkBlob } from '@open-pencil/fig/node-change'
import { guidToString as id } from '@open-pencil/kiwi/fig/guid'
import { TYPE } from '@open-pencil/kiwi/schema-runtime'
import { transformGeometryBlob } from '@open-pencil/scene-graph/copy'
import { GeometryCommand, readGeometryBlob } from '@open-pencil/scene-graph/geometry'

const hash = (bytes) => createHash('sha1').update(bytes).digest('hex')
const version = { app_version: 'v3.0.10.1', kiwi_version: 'v10.04' }
const fileVersion = 'v3.0.10.2'
const styles = {
  styleIdForFill: ['inheritFillStyleID', 'FILL'],
  styleIdForStrokeFill: ['inheritStrokeStyleID', 'FILL'],
  styleIdForGrid: ['inheritGridStyleID', 'GRID'],
  styleIdForEffect: ['inheritEffectStyleID', 'EFFECT'],
  styleIdForText: ['inheritTextStyleID', 'TEXT']
}
const propertyKeys = {
  componentPropDefs: 'componentPropDef',
  componentPropRefs: 'componentPropRef',
  componentPropAssignments: 'componentPropAssignment'
}
const isNode = (t) => t === 'PixsoNode' || t === 'TextStyleData' || t === 'VectorStyleData'
const numberOf = (o, k) => {
  o[k] = (o[k] ?? 0) + 1
}
const has = (x, k) => Object.hasOwn(x, k)
const size = (x) => (x === 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE' ? 'RESIZE_TO_FIT' : x)
const distance = (x) => (x === Infinity ? 3.4028234663852886e38 : x)
function tracks(map) {
  const entries = map.entries ?? []
  assert.equal(new Set(entries.map((r) => id(r.id))).size, entries.length, 'duplicate GRID track')
  assert.equal(
    new Set(entries.map((r) => r.position)).size,
    entries.length,
    'duplicate GRID position'
  )
  return [...entries]
    .sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
    .map((e) => e.id)
}
function sizing(map, order) {
  const entries = map.entries ?? [],
    byGuid = new Map(entries.map((r) => [id(r.id), r.trackSize]))
  assert.equal(byGuid.size, entries.length, 'duplicate GRID track size')
  order ??= entries.map((r) => r.id)
  assert.equal(byGuid.size, order.length, 'incomplete GRID tracks')
  return order.map((g) => {
    const track = byGuid.get(id(g))
    assert(track?.minSizing && same(track.minSizing, track.maxSizing), 'nonuniform GRID sizing')
    return { id: g, ...track.minSizing }
  })
}
function members(src) {
  const result = new Map([['VERSION', new TextEncoder().encode(JSON.stringify(version))]])
  for (const [key, bytes] of src.images) {
    assert.equal(hash(bytes), key, 'image identity mismatch')
    const name = key + '.png' // Pixso stores even JPEG payloads under their hash.png
    assert(!result.has(name), 'duplicate media member')
    result.set(name, bytes)
  }
  if (src.thumbnailPNG) result.set(hash(src.thumbnailPNG) + '.thumb.png', src.thumbnailPNG)
  return result
}
function textUnits(k, v) {
  if (v.units === 'PIXELS') return v
  if (k === 'lineHeight' && v.units === 'PERCENT' && v.value === 100)
    return { units: 'RAW', value: 1 }
  if (v.units === 'PERCENT') return { ...v, value: Math.fround(v.value / 100) }
  if (k === 'lineHeight' && v.units === 'RAW') return { units: 'PERCENT', value: v.value }
  throw new Error('Unverified ' + k + ' unit ' + v.units)
}
function geometry(blobs) {
  const used = new Set(),
    glyphs = new Map(),
    output = blobs.map((bytes) => ({ bytes }))
  function blob(index) {
    assert(
      Number.isInteger(index) && index >= 0 && blobs[index] instanceof Uint8Array,
      'absent blob ' + index
    )
    used.add(index)
    return index
  }
  function glyph(i) {
    const known = glyphs.get(i)
    if (known !== undefined) return known
    const bytes = blobs[blob(i)]
    const outline = bytes[0] === GeometryCommand.CLOSE ? bytes.subarray(1) : bytes
    let consumed = 0,
      open = false
    readGeometryBlob(outline, (cmd, coords, offset) => {
      assert(
        coords.every(Number.isFinite) && open === (cmd !== GeometryCommand.MOVE),
        'invalid glyph contour'
      )
      open = cmd !== GeometryCommand.CLOSE
      consumed = offset + coords.length * 4
    })
    assert(!open && consumed === outline.length, 'unsupported glyph outline')
    const result = bytes.length
      ? output.push({
          bytes: outline.length ? transformGeometryBlob(outline, 1, 0, 0, -1) : new Uint8Array()
        }) - 1
      : i
    glyphs.set(i, result)
    return result
  }
  return { output, blob, glyph, used, glyphs }
}
function rgba(c, opacity = 1) {
  const channel = (value) => {
    assert(value >= 0 && value <= 1, 'unrepresentable color')
    return Math.fround(value * 255)
  }
  return { r: channel(c.r), g: channel(c.g), b: channel(c.b), a: channel(c.a * opacity) }
}
export function project(
  src,
  paths,
  { schemaBytes, table },
  { diagnostic = false, review = false, mappings = [] } = {}
) {
  const fieldMaps = new Map(
    table.definitions.map((def) => [
      def,
      new Map(def.fields.filter((f) => !f.isDeprecated).map((f) => [f.name, f]))
    ])
  )
  const byId = new Map(src.nodeChanges.map((n) => [id(n.guid), n]))
  assert.equal(byId.size, src.nodeChanges.length)
  const doc = byId.get('0:0')
  assert.equal(doc?.type, 'DOCUMENT')
  const helperOwners = new Map()
  for (const row of mappings)
    if (row.kind === 'default') {
      const helper = byId.get(id(row.generatedComponentGuid)),
        frame = byId.get(id(row.sourceSlotGuid))
      assert(
        helper?.type === 'SYMBOL' &&
          !helperOwners.has(helper) &&
          frame?.type === 'INSTANCE' &&
          same(frame.symbolData?.symbolID, helper.guid)
      )
      assert(
        frame.componentPropRefs?.some(
          (r) =>
            !r.isDeleted &&
            r.componentPropNodeField === 'OVERRIDDEN_SYMBOL_ID' &&
            same(r.defID, row.defID)
        )
      )
      helperOwners.set(helper, frame)
    }
  const styleIndex = figInterchange.createResourceResolver(
    src.nodeChanges.filter((n) => n.styleType)
  )
  const media = members(src),
    geo = geometry(src.blobs)
  const audit = { mapped: {}, limitations: {}, errors: {}, examples: {}, pathStats: paths.stats }
  let owner = '0:0'
  function note(type, label) {
    numberOf(audit[type], label)
    if (!has(audit.examples, label)) audit.examples[label] = owner
    if (type === 'errors' && !review) throw new Error(`${label} at ${owner}`)
  }
  const limit = (k) => note('limitations', k),
    bad = (k) => note('errors', k),
    mapped = (k) => numberOf(audit.mapped, k)
  function link(k, ref) {
    if (ref.guid && ['0:0', '4294967295:4294967295'].includes(id(ref.guid))) return ref.guid
    assert(!!ref.guid !== !!ref.assetRef, 'ambiguous style address')
    const ids = styleIndex.candidates(ref)
    const style = byId.get(ids[0])
    assert(
      ids.length === 1 && style?.styleType === styles[k][1],
      `ambiguous or missing ${k} at ${owner}`
    )
    return style.guid
  }
  function value(field, v) {
    switch (field.type) {
      case TYPE.MESSAGE:
      case TYPE.STRUCT:
        return record(field.definition, v)
      case TYPE.ENUM:
        if (!field.definition.values.has(v)) bad(`${field.definition.name}=${v}`)
        return v
      case TYPE.FLOAT:
        assert(typeof v === 'number')
        return Math.fround(v)
      case TYPE.INT:
        assert(Number.isInteger(v) && v >= -2147483648 && v <= 2147483647, field.name + ' int')
        break
      case TYPE.UINT:
        assert(Number.isInteger(v) && v >= 0 && v <= 4294967295, field.name + ' uint')
        break
      case TYPE.BOOL:
        assert(typeof v === 'boolean', field.name + ' bool')
        break
      case TYPE.STRING:
        assert(typeof v === 'string', field.name + ' string')
        break
      default:
        throw new Error(`unhandled ${field.name}/${field.type}`)
    }
    return v
  }
  function record(def, source) {
    const t = def.name
    if (t === 'Color') return rgba(source)
    const out = {},
      fields = fieldMaps.get(def)
    function put(k, v) {
      const field = fields.get(k)
      if (!field) {
        bad(t + '.' + k)
        return
      }
      assert(!has(out, k), `conflicting ${t}.${k}`)
      if (!field.isArray) out[k] = value(field, v)
      else if (field.type === TYPE.BYTE) {
        assert(v instanceof Uint8Array, k)
        out[k] = v
      } else {
        assert(Array.isArray(v), k + ' array')
        out[k] = v.map((x) => value(field, x))
      }
    }
    const node = isNode(t),
      grid = node && source.stackMode === 'GRID'
    // Match OpenPencil's isFrameStoredGroup and FIG clipsContent semantics.
    const fit = node && source.type === 'FRAME' && source.resizeToFit === true
    const group = fit && (!source.stackMode || source.stackMode === 'NONE')
    if (fit) {
      put('frameMaskDisabled', true)
      mapped(group ? 'nonclipping-group' : 'nonclipping-fit-stack')
    }
    if (node && source.stackMode && source.stackMode !== 'NONE') {
      if (!has(source, 'stackPrimarySizing')) put('stackPrimarySizing', 'RESIZE_TO_FIT')
      if (!has(source, 'stackCounterSizing')) put('stackCounterSizing', 'FIXED')
      if (!has(source, 'stackWrap')) put('stackWrap', 'NO_WRAP')
      if (!has(source, 'stackReverseZIndex')) put('autoLayoutItemReverseDraw', false)
      for (const [side, v] of Object.entries({
        Left: source.stackHorizontalPadding,
        Right: source.stackPaddingRight,
        Top: source.stackVerticalPadding,
        Bottom: source.stackPaddingBottom
      }))
        put('stackPadding' + side, v ?? source.stackPadding ?? 0)
      put('stackSpacing', grid ? (source.gridColumnGap ?? 0) : (source.stackSpacing ?? 0))
      put(
        'stackCounterSpacing',
        grid ? (source.gridRowGap ?? 0) : (source.stackCounterSpacing ?? 0)
      )
    }
    if (node && source.styleType && source.key)
      put('sharedStyleMasterData', {
        styleKey: source.key,
        sortPosition: source.parentIndex.position
      })
    if (node && (source.variableConsumptionMap || source.parameterConsumptionMap)) {
      const entries = [],
        inputs = variableConsumptionEntries(source)
      for (const e of inputs) {
        const k = e.variableField
        if (grid && (k === 'STACK_SPACING' || k === 'STACK_COUNTER_SPACING')) {
          const native = inputs.find(
            (x) => x.variableField === (k === 'STACK_SPACING' ? 'GRID_COLUMN_GAP' : 'GRID_ROW_GAP')
          )
          if (native) {
            if (!same(native.variableData, e.variableData)) limit('inactive-linear-binding')
            continue
          }
        }
        if (
          ['VISIBLE', 'TEXT_DATA', 'OVERRIDDEN_SYMBOL_ID', 'SLOT_CONTENT_ID'].includes(k) &&
          e.variableData?.dataType === 'PROP_REF'
        ) {
          const ref = e.variableData.value?.propRefValue?.defId
          // Materialized references, including the swap strategy, carry these bindings.
          const holder = helperOwners.get(source) ?? source
          const field =
            k === 'SLOT_CONTENT_ID' && holder.type === 'INSTANCE' ? 'OVERRIDDEN_SYMBOL_ID' : k
          const mirrored =
            holder === source ||
            variableConsumptionEntries(holder).some((candidate) => same(candidate, e))
          if (
            mirrored &&
            holder.componentPropRefs?.some(
              (r) => !r.isDeleted && r.componentPropNodeField === field && same(r.defID, ref)
            )
          )
            mapped((holder === source ? 'property-binding.' : 'duplicated-helper-binding.') + field)
          else bad('unmatched-binding.' + k)
        } else if (k === 'GRID_COLUMN_GAP' || k === 'GRID_ROW_GAP') {
          const variableField = k === 'GRID_COLUMN_GAP' ? 'STACK_SPACING' : 'STACK_COUNTER_SPACING'
          if (grid) {
            entries.push({ ...e, variableField })
            mapped(k)
          } else if (
            !inputs.some(
              (r) => r.variableField === variableField && same(r.variableData, e.variableData)
            )
          )
            limit('inactive-grid-binding')
        } else entries.push(e)
      }
      if (entries.length || source.variableConsumptionMap)
        put('variableConsumptionMap', { entries })
    }
    if (node && (source.textData || source.derivedTextData)) {
      const text = source.textData ?? {},
        layout = source.derivedTextData ?? {}
      for (const k of Object.keys(layout))
        assert(!has(text, k) || same(text[k], layout[k]), 'conflicting text ' + k)
      put('textData', { ...text, ...layout })
    }
    for (const [k, v] of Object.entries(source)) {
      if (node) {
        if (
          [
            'textData',
            'derivedTextData',
            'variableConsumptionMap',
            'parameterConsumptionMap'
          ].includes(k)
        )
          continue
        if (has(propertyKeys, k)) {
          put(propertyKeys[k], v)
          continue
        }
        if (has(styles, k)) {
          put(styles[k][0], link(k, v))
          mapped(k)
          continue
        }
        if (k === 'guidPath') {
          put(k, { guids: paths.address(source) })
          continue
        }
        if (k === 'fontVersion' && t === 'TextStyleData') {
          limit('range-font-version')
          continue
        }
        if (k === 'vectorData' && v.styleOverrideTable?.some((row) => has(row, 'fillPaints'))) {
          const paints = [],
            vertices = [],
            seen = new Set()
          for (const row of v.styleOverrideTable) {
            const { styleID, fillPaints, ...rest } = row
            assert(styleID > 0 && !seen.has(styleID), 'conflicting region style')
            seen.add(styleID)
            if (fillPaints) {
              // Query the existing FIG network decoder for this one style, without
              // converting its paint data through an intermediate graph color.
              const { regions } = decodeVectorNetworkBlob(src.blobs[v.vectorNetworkBlob], [
                { styleID, fillPaints: [] }
              ])
              const start = paints.length
              for (const [regionId, region] of regions.entries())
                if (region.fills) paints.push({ regionId, paints: fillPaints })
              if (paints.length === start) limit('unused-region-fill')
            }
            if (Object.keys(rest).length) vertices.push({ styleID, ...rest })
          }
          if (paints.length)
            put(
              'vectorPaints',
              paints.sort((a, b) => a.regionId - b.regionId)
            )
          put(k, { ...v, styleOverrideTable: vertices })
          continue
        }
        if (
          t === 'VectorStyleData' &&
          ((k === 'cornerSmoothing' && v === 0) ||
            (k === 'strokeCapSize' && v.units === 'RAW' && v.value === 0))
        )
          continue
        if (k === 'type') {
          put(k, v === 'ROUNDED_RECTANGLE' ? 'RECTANGLE' : group ? 'GROUP' : v)
          continue
        }
        if (fit && (k === 'resizeToFit' || k === 'frameMaskDisabled')) continue
        if (k === 'prototypeStartingPoint') {
          put('prototypeStartPt', v)
          continue
        }
        if (k === 'strokeSeed' && typeof v === 'bigint') {
          assert(v >= 0n && v < 1n << 64n, 'invalid seed')
          const int = BigInt.asIntN(32, v)
          if (int !== v) limit('stroke-seed-high-bits')
          put(k, Number(int))
          continue
        }
        if (k === 'lineHeight' || k === 'letterSpacing') {
          put(k, textUnits(k, v))
          continue
        }
        if (k === 'stackChildPrimaryGrow') {
          assert(v === 0 || v === 1, 'unsupported grow ratio')
          put('stackChildPrimarySizing', v ? 'RESIZE_TO_FIT' : 'FIXED')
          continue
        }
        if (k === 'stackChildAlignSelf') {
          if (v !== 'STRETCH' && v !== 'AUTO') limit('child-align.' + v)
          put('stackChildCounterSizing', v === 'STRETCH' ? 'RESIZE_TO_FIT' : 'FIXED')
          continue
        }
        if (k === 'stackPositioning') {
          assert(['AUTO', 'ABSOLUTE'].includes(v))
          put('autoLayoutAbsolutePos', v === 'ABSOLUTE')
          continue
        }
        if (k === 'stackReverseZIndex') {
          put('autoLayoutItemReverseDraw', v)
          continue
        }
        if (k === 'bordersTakeSpace') {
          put('autoLayoutIncludeBorders', v)
          continue
        }
        if (k === 'stackPrimaryAlignItems' && v === 'SPACE_BETWEEN') {
          put(k, 'SPACE_EVENLY')
          continue
        }
        if (k === 'stackPrimarySizing' || k === 'stackCounterSizing') {
          put(k, size(v))
          continue
        }
        if (
          k === 'stackHorizontalPadding' ||
          k === 'stackVerticalPadding' ||
          k === 'stackPaddingRight' ||
          k === 'stackPaddingBottom' ||
          k === 'stackPadding' ||
          k === 'stackSpacing' ||
          k === 'stackCounterSpacing'
        ) {
          if (!source.stackMode || source.stackMode === 'NONE')
            put(
              {
                stackVerticalPadding: 'stackPaddingTop',
                stackHorizontalPadding: 'stackPaddingLeft'
              }[k] ?? k,
              v
            )
          else if (grid && k === 'stackSpacing' && v !== out.stackSpacing)
            mapped('grid-column-gap-precedes-legacy-spacing')
          continue
        }
        if (k === 'gridColumnGap' || k === 'gridRowGap') {
          if (!grid) {
            const linearField = k === 'gridColumnGap' ? 'stackSpacing' : 'stackCounterSpacing'
            if (v !== (source[linearField] ?? 0)) limit('inactive-' + k)
          }
          continue
        }
        if (k === 'gridRows' || k === 'gridColumns') {
          put(k, tracks(v))
          continue
        }
        if (k === 'gridRowsSizing' || k === 'gridColumnsSizing') {
          const axes = source[k.slice(0, -6)]
          put(k, sizing(v, axes && tracks(axes)))
          continue
        }
        if (k === 'minSize' || k === 'maxSize' || k === 'targetAspectRatio') {
          if (!v.value) {
            limit('clear.' + k)
            continue
          }
          put(k, { x: distance(v.value.x), y: distance(v.value.y) })
          continue
        }
        if (k === 'fontVariantCommonLigatures' || k === 'fontVariantContextualLigatures') {
          if (!v) limit(k + '.false')
          else mapped(k + '.default')
          continue
        }
        if (k === 'listSpacing' && v === 0) continue
        if (k === 'codeObjectType' && v === 'WEB_LAYER_GENERIC') {
          limit('unavailable-code-object')
          continue
        }
        if (
          [
            'variantPropSpecs',
            'detachedSymbolId',
            'textExplicitLayoutVersion',
            'textBidiVersion',
            'emojiImageSet',
            'stackLayoutVersion',
            'textDecorationSkipInk',
            'listSpacing',
            'vectorOperationVersion',
            'lockMode',
            'textUnderlineOffset',
            'textDecorationThickness',
            'sectionStatusInfo',
            'isCollectionExtendable',
            'isPageDivider',
            'handoffStatusMap',
            'libraryMoveHistory',
            'codeExportName',
            'sourceControlConfig',
            'makeContentState'
          ].includes(k)
        ) {
          limit(t + '.' + k)
          continue
        }
      }
      if (t === 'TextData') {
        if (k === 'characterStyleIDs' && v.length && typeof source.characters === 'string') {
          const length = source.characters.length
          assert(v.length <= length, 'invalid text style range')
          if (v.length < length) mapped('inherited-style-suffix')
          put(k, v.concat(Array(length - v.length).fill(0)))
          continue
        }
        if (k === 'lines') {
          put('paragraphStyle', v)
          continue
        }
        if (k === 'derivedLines' || k === 'logicalIndexToCharacterOffsetMap') {
          limit(t + '.' + k)
          continue
        }
      }
      if (t === 'ParagraphStyle') {
        if (k === 'lineType') {
          put('listType', v)
          continue
        }
        if (k === 'styleId' && v === 0) continue
      }
      if (t === 'Glyph') {
        if (k === 'commandsBlob') {
          put('blobIndex', geo.glyph(v))
          continue
        }
        if (k === 'rotation' && v === 0) continue
        if (k === 'emojiCodePoints') {
          limit('emoji-metadata')
          continue
        }
      }
      if (t === 'Path') {
        if (k === 'commandsBlob') {
          put('blobIndex', geo.blob(v))
          continue
        }
        if (k === 'styleID') {
          if (v !== 0) limit('Path.styleID')
          continue
        }
      }
      if (t === 'VectorData' && k === 'vectorNetworkBlob') {
        put(k, geo.blob(v))
        continue
      }
      if (t === 'Guide') {
        if (k === 'axis') {
          assert(v === 'X' || v === 'Y')
          put(k, v === 'X' ? 'Y' : 'X')
          continue
        }
        if (k === 'offset') {
          put(k, 0)
          put('distance', v)
          continue
        }
      }
      if (t === 'EditInfo' && k === 'userId') {
        put('userID', v)
        continue
      }
      if (t === 'EditInfo' && k === 'createdAt') {
        put('createAt', v)
        continue
      }
      if (t === 'PrototypeInteraction' && k === 'stateManagementVersion') {
        limit(t + '.' + k)
        continue
      }
      if (
        (t === 'PrototypeAction' && k === 'transitionDuration') ||
        (t === 'PrototypeEvent' && k === 'transitionTimeout')
      ) {
        put(k, v * 1000)
        continue
      }
      if (t === 'Paint' && k === 'color' && source.type === 'SOLID') {
        assert(v.a === 1 || source.opacity === 1, 'doubly translucent paint')
        out.color = rgba(v, source.opacity)
        continue
      }
      if ((t === 'Paint' || t === 'Effect') && k === 'authoredColor') {
        assert(v.space === 'DEFAULT', 'unverified color conversion')
        mapped('default-color-space')
        continue
      }
      if (t === 'ComponentPropDef' && k === 'slotPropConfig' && source.type === 'INSTANCE_SWAP') {
        mapped('lowered-slot-config')
        continue
      }
      if (t === 'ComponentPropAssignment' && k === 'legacyDerivedTextData') {
        limit(t + '.' + k)
        continue
      }
      if (
        t === 'Paint' &&
        [
          'imageShouldColorManage',
          'thumbHash',
          'altText',
          'interpolationColorSpace',
          'interpolationHueMethod',
          'authoredStops'
        ].includes(k)
      ) {
        limit(t + '.' + k)
        continue
      }
      if (
        t === 'ExportSettings' &&
        ['useAbsoluteBounds', 'useBicubicSampler', 'svgAnimated'].includes(k)
      ) {
        limit(t + '.' + k)
        continue
      }
      put(k, v)
    }
    return out
  }
  const pixsoNodes = []
  for (const n of src.nodeChanges) {
    owner = id(n.guid)
    if (n === doc) {
      limit('root.document-metadata')
      continue
    }
    assert(n.parentIndex?.guid && byId.has(id(n.parentIndex.guid)), 'missing parent')
    pixsoNodes.push(record(table.definition('PixsoNode'), n))
  }
  audit.blobs = {
    source: src.blobs.length,
    used: geo.used.size,
    glyphs: geo.glyphs.size,
    target: geo.output.length
  }
  if (review) return { audit }
  if (!diagnostic && Object.keys(audit.limitations).some((k) => k !== 'root.document-metadata'))
    throw new Error('Unrepresented fields; review first')
  const message = {
    type: 'FIC_DOCUMENT',
    sessionID: 2,
    pixsoNodes,
    blobs: geo.output,
    createVersion: fileVersion,
    lastOpenVersion: fileVersion,
    fileMeta: { fileSource: 'PixDoc', fontIncorrect: 'None' }
  }
  return {
    archive: { version, documentMember: 'document.pix', schemaBytes, message, members: media },
    audit
  }
}
