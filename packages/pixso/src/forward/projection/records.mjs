import { ok } from 'node:assert/strict'

import { TYPE } from '@open-pencil/kiwi/schema-runtime'

import { nodeFields, prepareNode, textStyleFields, vectorStyleFields } from './node.mjs'

function rgba(c, opacity = 1) {
  const channel = (value) => {
    ok(value >= 0 && value <= 1, 'unrepresentable color')
    return Math.fround(value * 255)
  }
  return { r: channel(c.r), g: channel(c.g), b: channel(c.b), a: channel(c.a * opacity) }
}

function limitField({ kind, limit }, _value, key) {
  limit(kind + '.' + key)
}

function authoredColor({ mapped }, value) {
  ok(value.space === 'DEFAULT', 'unverified color conversion')
  mapped('default-color-space')
}

const nodeKinds = new Map([
  ['PixsoNode', nodeFields],
  ['TextStyleData', textStyleFields],
  ['VectorStyleData', vectorStyleFields]
])

const recordKinds = new Map(
  Object.entries({
    TextData: {
      characterStyleIDs({ source, mapped, put }, value, key) {
        if (value.length && typeof source.characters === 'string') {
          const length = source.characters.length
          ok(value.length <= length, 'invalid text style range')
          if (value.length < length) mapped('inherited-style-suffix')
          put(key, value.concat(Array.from({ length: length - value.length }, () => 0)))
        } else put(key, value)
      },
      lines: ({ put }, value) => put('paragraphStyle', value),
      derivedLines: limitField,
      logicalIndexToCharacterOffsetMap: limitField
    },
    ParagraphStyle: {
      lineType: ({ put }, value) => put('listType', value),
      styleId({ put }, value, key) {
        if (value !== 0) put(key, value)
      }
    },
    Glyph: {
      commandsBlob: ({ document, put }, value) => put('blobIndex', document.geometry.glyph(value)),
      rotation({ put }, value, key) {
        if (value !== 0) put(key, value)
      },
      emojiCodePoints: ({ limit }) => limit('emoji-metadata')
    },
    Path: {
      commandsBlob: ({ document, put }, value) => put('blobIndex', document.geometry.blob(value)),
      styleID({ limit }, value) {
        if (value !== 0) limit('Path.styleID')
      }
    },
    VectorData: {
      vectorNetworkBlob: ({ document, put }, value, key) => put(key, document.geometry.blob(value))
    },
    Guide: {
      axis({ put }, value, key) {
        ok(value === 'X' || value === 'Y')
        put(key, value === 'X' ? 'Y' : 'X')
      },
      offset({ put }, value, key) {
        put(key, 0)
        put('distance', value)
      }
    },
    EditInfo: {
      userId: ({ put }, value) => put('userID', value),
      createdAt: ({ put }, value) => put('createAt', value)
    },
    PrototypeInteraction: { stateManagementVersion: limitField },
    PrototypeAction: { transitionDuration: ({ put }, value, key) => put(key, value * 1000) },
    PrototypeEvent: { transitionTimeout: ({ put }, value, key) => put(key, value * 1000) },
    Paint: {
      color({ source, put, out }, value, key) {
        if (source.type !== 'SOLID') {
          put(key, value)
          return
        }
        const { opacity = 1 } = source
        ok(value.a === 1 || opacity === 1, 'doubly translucent paint')
        // Already in Pixso units; don't run the Color conversion a second time.
        out.color = rgba(value, opacity)
      },
      authoredColor,
      imageShouldColorManage: limitField,
      thumbHash: limitField,
      altText: limitField,
      interpolationColorSpace: limitField,
      interpolationHueMethod: limitField,
      authoredStops: limitField
    },
    Effect: { authoredColor },
    ComponentPropDef: {
      slotPropConfig({ source, mapped, put }, value, key) {
        if (source.type === 'INSTANCE_SWAP') mapped('lowered-slot-config')
        else put(key, value)
      }
    },
    ComponentPropAssignment: { legacyDerivedTextData: limitField },
    ExportSettings: {
      useAbsoluteBounds: limitField,
      useBicubicSampler: limitField,
      svgAnimated: limitField
    }
  })
)

export function createRecordProjector(table, document) {
  const fieldMaps = new Map(
    table.definitions.map((def) => [
      def,
      new Map(def.fields.filter((f) => !f.isDeprecated).map((f) => [f.name, f]))
    ])
  )

  function value(field, v, notes) {
    switch (field.type) {
      case TYPE.MESSAGE:
      case TYPE.STRUCT:
        return projectRecord(field.definition, v, notes)
      case TYPE.ENUM:
        if (!field.definition.values.has(v)) notes.bad(`${field.definition.name}=${v}`)
        return v
      case TYPE.FLOAT:
        ok(typeof v === 'number')
        return Math.fround(v)
      case TYPE.INT:
        ok(Number.isInteger(v) && v >= -2147483648 && v <= 2147483647, field.name + ' int')
        break
      case TYPE.UINT:
        ok(Number.isInteger(v) && v >= 0 && v <= 4294967295, field.name + ' uint')
        break
      case TYPE.BOOL:
        ok(typeof v === 'boolean', field.name + ' bool')
        break
      case TYPE.STRING:
        ok(typeof v === 'string', field.name + ' string')
        break
      default:
        throw new Error(`unhandled ${field.name}/${field.type}`)
    }
    return v
  }

  function projectRecord(def, source, notes) {
    const kind = def.name
    if (kind === 'Color') return rgba(source)
    const out = {}
    const fields = fieldMaps.get(def)
    function put(key, v) {
      const field = fields.get(key)
      if (!field) {
        notes.bad(kind + '.' + key)
        return
      }
      ok(!Object.hasOwn(out, key), `conflicting ${kind}.${key}`)
      if (!field.isArray) out[key] = value(field, v, notes)
      else if (field.type === TYPE.BYTE) {
        ok(v instanceof Uint8Array, key)
        out[key] = v
      } else {
        ok(Array.isArray(v), key + ' array')
        out[key] = v.map((x) => value(field, x, notes))
      }
    }
    const record = { kind, source, out, put, document, ...notes }
    const nodeRules = nodeKinds.get(kind)
    const rules = nodeRules ?? recordKinds.get(kind)
    const prepared = nodeRules ? prepareNode(record) : record
    // Walk the original entries so recursive writes, collisions and audit notes keep their order.
    for (const [key, v] of Object.entries(source)) {
      if (rules && Object.hasOwn(rules, key)) rules[key](prepared, v, key)
      else put(key, v)
    }
    return out
  }
  return projectRecord
}
