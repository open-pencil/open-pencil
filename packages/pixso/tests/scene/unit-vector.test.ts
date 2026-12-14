import { expect, test } from 'bun:test'

import { rootWidthAlias } from '#pixso/scene/unit-vector.ts'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
const g = (localID: number) => ({ sessionID: 1, localID })
const t = { m00: 1, m01: 0, m02: 7, m10: 0, m11: 1, m12: 0 },
  size = { x: 32, y: 32 }
const alias = { value: { alias: { guid: g(8) } }, dataType: 'ALIAS', resolvedDataType: 'FLOAT' }
const preset = [
  {
    suffix: '',
    imageType: 'SVG',
    constraint: { type: 'CONTENT_SCALE', value: 1 },
    svgDataName: true,
    svgIDMode: 'IF_NEEDED',
    svgOutlineText: true,
    contentsOnly: true,
    svgForceStrokeMasks: false,
    colorProfile: 'SRGB'
  }
]
function build() {
  const master: RuntimeMessage = {
    type: 'SYMBOL',
    guid: g(1),
    size,
    transform: t,
    name: 'Series',
    exportSettings: preset
  }
  const expression = {
    expressionFunction: 'MULTIPLY',
    expressionArguments: [
      { value: { floatValue: 1 }, dataType: 'FLOAT', resolvedDataType: 'FLOAT' },
      alias
    ]
  }
  const override = {
    guidPath: { guids: [g(1)] },
    variableConsumptionMap: {
      entries: [
        {
          variableField: 'WIDTH',
          variableData: {
            dataType: 'EXPRESSION',
            resolvedDataType: 'FLOAT',
            value: { expressionValue: expression }
          }
        }
      ]
    }
  }
  const child: RuntimeMessage = {
    type: 'VECTOR',
    guid: g(2),
    size,
    transform: t,
    strokeGeometry: [{ blobIndex: 1 }]
  }
  const cache: RuntimeMessage = {
    guidPath: { guids: [g(2)] },
    size,
    strokeGeometry: child.strokeGeometry,
    transform: t
  }
  const raw: RuntimeMessage = {
    type: 'INSTANCE',
    frameMaskDisabled: false,
    guid: g(3),
    size,
    transform: t,
    name: 'Series',
    symbolData: { symbolID: g(1), uniformScaleFactor: 1, symbolOverrides: [override] },
    derivedSymbolData: [cache],
    variableConsumptionMap: { entries: [{ variableField: 'WIDTH', variableData: alias }] }
  }
  return { raw, master, child, cache, override, expression }
}
const verify = ({ raw, master, child }: ReturnType<typeof build>) =>
  rootWidthAlias(raw, master, [child])
test('exact unit alias stays live and returns the intact SVG preset', () =>
  expect(verify(build())).toEqual({ width: 32, masterPreset: preset }))
for (const [name, change] of [
  [
    'different effective root clipping',
    (f) => {
      f.raw.frameMaskDisabled = true
    }
  ],
  [
    'non-unit multiply',
    (f) => {
      f.expression.expressionArguments[0] = {
        value: { floatValue: 2 },
        dataType: 'FLOAT',
        resolvedDataType: 'FLOAT'
      }
    }
  ],
  [
    'unsaved resize',
    (f) => {
      f.raw.size = { x: 20, y: 32 }
    }
  ],
  [
    'foreign child',
    (f) => {
      f.cache.guidPath = { guids: [g(4)] }
    }
  ],
  [
    'differing child outline',
    (f) => {
      f.cache.strokeGeometry = [{ blobIndex: 4 }]
    }
  ],
  [
    'extra effect authoring',
    (f) => {
      Object.assign(f.override, { effects: [] })
    }
  ],
  [
    'a novel export preset',
    (f) => {
      f.master.exportSettings = [{ imageType: 'OTHER' }]
    }
  ],
  [
    'a local export preset',
    (f) => {
      f.raw.exportSettings = preset
    }
  ]
] satisfies [string, (f: ReturnType<typeof build>) => void][]) {
  test(`refuses ${name}`, () => {
    const f = build()
    change(f)
    expect(verify(f)).toBeUndefined()
  })
}
