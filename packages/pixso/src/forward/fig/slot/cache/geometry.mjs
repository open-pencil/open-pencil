import { compact } from 'es-toolkit'

import {
  VARIABLE_BINDING_FIELDS_INVERSE,
  variableConsumptionEntries
} from '@open-pencil/fig/node-change'

const has = Object.hasOwn
const geometryBindings = new Map([
  ['WIDTH', ['size', (props) => props.size?.x]],
  ['HEIGHT', ['size', (props) => props.size?.y]],
  ['MIN_WIDTH', ['minSize', (props) => props.minSize?.value?.x]],
  ['MIN_HEIGHT', ['minSize', (props) => props.minSize?.value?.y]],
  ['MAX_WIDTH', ['maxSize', (props) => props.maxSize?.value?.x]],
  ['MAX_HEIGHT', ['maxSize', (props) => props.maxSize?.value?.y]],
  ['X_POSITION', ['transform', (props) => props.transform?.m02]],
  ['Y_POSITION', ['transform', (props) => props.transform?.m12]],
  ['ROTATION', ['transform', (props) => rotation(props.transform)]]
])

function rotation(matrix) {
  const reflected = matrix.m00 * matrix.m11 - matrix.m01 * matrix.m10 < 0
  return Math.atan2(matrix.m10, reflected ? matrix.m11 : matrix.m00) * (180 / Math.PI)
}

// JSON.stringify maps NaN/Infinity to null. Diagnostics must distinguish actual
// source non-finite coordinates from absent fields and nullable schema records.
function diagnosticValue(value) {
  if (value === undefined) return '[absent]'
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value)
  if (Array.isArray(value)) return value.map(diagnosticValue)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([field, child]) => [field, diagnosticValue(child)])
    )
  return value
}
export function floatRecord(value, fields, owner, path, field, provenance, issue) {
  if (
    !value ||
    typeof value !== 'object' ||
    fields.some(
      (name) =>
        typeof value[name] !== 'number' ||
        !Number.isFinite(value[name]) ||
        !Number.isFinite(Math.fround(value[name]))
    )
  ) {
    issue(owner, path, `incomplete-or-nonfinite-${field}`, { provenance: provenance() })
    return null
  }
  if (field === 'size' && (value.x < 0 || value.y < 0)) {
    issue(owner, path, 'negative-size')
    return null
  }
  return Object.fromEntries(fields.map((name) => [name, Math.fround(value[name])]))
}

export function createGeometryProvenance({ byId, indices, resolveOccurrencePath }) {
  function geometryProvenance(target, chain, field, variableField) {
    const layoutFields = [
      'stackMode',
      'stackPrimarySizing',
      'stackCounterSizing',
      'stackPositioning',
      'stackChildPrimaryGrow',
      'stackChildAlignSelf',
      'textAutoResize',
      'resizeToFit',
      'preserveRatio',
      'targetAspectRatio',
      'horizontalConstraint',
      'verticalConstraint',
      'minSize',
      'maxSize'
    ]
    const layout = (record) =>
      Object.fromEntries(layoutFields.map((name) => [name, diagnosticValue(record[name])]))
    function declaration(record) {
      const result = {
        present: has(record, field),
        value: diagnosticValue(record[field]),
        layout: layout(record)
      }
      if (variableField) {
        const matching = (entry) => entry.variableField === variableField
        result.legacyBindings = diagnosticValue(
          (record.variableConsumptionMap?.entries ?? []).filter(matching)
        )
        result.parameterBindings = diagnosticValue(
          (record.parameterConsumptionMap?.entries ?? []).filter(matching)
        )
      }
      return result
    }
    const sourceRecords = []
    for (const id of new Set(compact([target.sourceId, target.mainComponentId]))) {
      const source = byId.get(id)
      if (source) sourceRecords.push({ declaredBy: id, ...declaration(source) })
    }
    const activeAncestors = new Set([...chain, target])
    const { propertyClaims, derivedRecords } = activeGeometryEvidence(activeAncestors, target, {
      field,
      variableField,
      layoutFields,
      declaration,
      byId,
      indices,
      resolveOccurrencePath
    })
    const result = {
      sourceId: target.sourceId,
      mainComponentId: target.mainComponentId,
      field,
      layoutScale: target.layoutScale ?? 1
    }
    if (variableField) {
      result.variableBindingScale =
        target.variableBindingScales?.[VARIABLE_BINDING_FIELDS_INVERSE[variableField]] ?? 1
    }
    return {
      ...result,
      effective: diagnosticValue(target.properties[field]),
      layout: layout(target.properties),
      sourceRecords,
      propertyClaims,
      derivedRecords,
      ancestors: chain.map((ancestor) => ({
        sourceId: ancestor.sourceId,
        mainComponentId: ancestor.mainComponentId,
        size: diagnosticValue(ancestor.properties.size),
        layout: layout(ancestor.properties)
      })),
      children: target.children.map((child) => ({
        sourceId: child.sourceId,
        size: diagnosticValue(child.properties.size),
        layout: layout(child.properties)
      })),
      basisPolicy:
        'Source/component declarations, active property claims and matching saved cache records are evidence, not interchangeable values. Installed interpretation applies declaration-space scaling and placed constraints before saved derived bounds. A mismatch does not establish cache corruption or that a scalar binding wins: aspect locks, HUG, text measurement and width/height override precedence require independent layout evaluation, which this occurrence interpreter does not perform.'
    }
  }
  return geometryProvenance
}

function claimsGeometry(record, field, layoutFields, variableField) {
  return (
    has(record, field) ||
    layoutFields.some((name) => has(record, name)) ||
    (variableField &&
      variableConsumptionEntries(record).some((entry) => entry.variableField === variableField))
  )
}

function activeGeometryEvidence(
  ancestors,
  target,
  { field, variableField, layoutFields, declaration, byId, indices, resolveOccurrencePath }
) {
  const propertyClaims = [],
    derivedRecords = [],
    seenDerived = new Set()
  for (const ancestor of ancestors) {
    for (const claim of ancestor.propertyClaims ?? []) {
      const record = claim.properties
      if (!claimsGeometry(record, field, layoutFields, variableField)) continue
      try {
        if (resolveOccurrencePath(ancestor, claim.path) === target)
          propertyClaims.push({
            declaredBy: claim.declaredBy,
            path: structuredClone(claim.path),
            ...declaration(record)
          })
      } catch {
        // Report only declarations that resolve to this active occurrence.
        continue
      }
    }
    for (const id of new Set(compact([ancestor.sourceId, ancestor.mainComponentId]))) {
      for (const [index, entry] of (byId.get(id)?.derivedSymbolData ?? []).entries()) {
        if (
          !has(entry, field) ||
          !entry.guidPath?.guids?.length ||
          seenDerived.has(`${id}/${index}`)
        )
          continue
        try {
          if (resolveOccurrencePath(ancestor, entry.guidPath.guids) !== target) continue
          seenDerived.add(`${id}/${index}`)
          derivedRecords.push({
            declaredBy: id,
            index,
            fieldPath: `Message.nodeChanges[${indices.get(id)}].derivedSymbolData[${index}].${field}`,
            path: structuredClone(entry.guidPath.guids),
            value: diagnosticValue(entry[field])
          })
        } catch {
          // Inactive cache records are not this occurrence's basis.
          continue
        }
      }
    }
  }
  return { propertyClaims, derivedRecords }
}

export function validateGeometryBindings(
  occurrence,
  chain,
  path,
  { owner, fields, issue, resolveNumericVariable, modeRecords, geometryProvenance }
) {
  const props = fields(occurrence)
  for (const binding of variableConsumptionEntries(props)) {
    const geometry = geometryBindings.get(binding.variableField)
    // The installed map merger preserves field-only entries specifically as
    // unbind tombstones (including modern entries that clear legacy aliases).
    if (!geometry || !has(binding, 'variableData')) continue
    const [geometryField, readActual] = geometry
    let literal
    try {
      literal = resolveNumericVariable(binding.variableData, modeRecords([...chain, occurrence]))
    } catch (error) {
      issue(owner, path, 'unresolved-active-geometry-variable', {
        variableField: binding.variableField,
        detail: error.message,
        binding: diagnosticValue(binding),
        provenance: geometryProvenance(occurrence, chain, geometryField, binding.variableField)
      })
      continue
    }
    const field = VARIABLE_BINDING_FIELDS_INVERSE[binding.variableField]
    const expected = literal * (occurrence.variableBindingScales?.[field] ?? 1)
    if (binding.variableField === 'ROTATION' && !props.transform) {
      issue(owner, path, 'unsupported-resolved-geometry-variable-field', {
        variableField: binding.variableField
      })
      continue
    }
    const actual = readActual(props)
    if (
      !Number.isFinite(expected) ||
      !Number.isFinite(actual) ||
      Math.fround(actual) !== Math.fround(expected)
    )
      issue(owner, path, 'literal-geometry-binding-disagrees-with-effective-size', {
        variableField: binding.variableField,
        expected,
        evaluated: diagnosticValue(actual),
        expectedFloat32: diagnosticValue(Math.fround(expected)),
        evaluatedFloat32: diagnosticValue(Math.fround(actual)),
        binding: diagnosticValue(binding),
        provenance: geometryProvenance(occurrence, chain, geometryField, binding.variableField)
      })
  }
}
