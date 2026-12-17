import { computed } from 'vue'

import { panelNumber } from '@open-pencil/core/geometry'
import type { RelativeSize } from '@open-pencil/scene-graph'
import type { LayoutAxis } from '@open-pencil/vue/controls/layout'
import { useMessages } from '@open-pencil/vue/i18n'
import { useLayoutControlsContext } from '@open-pencil/vue/primitives/LayoutControls'

/** An entry of a size field's menu and what choosing it does. */
interface SizeMenuItem {
  value: string
  label: string
  checked?: boolean
  choose: () => void
}

/**
 * What a size field shows: the share of a relative axis, else the size, rounded to two decimals as
 * every number in Figma's panel is. The layer keeps the exact value.
 */
export function sizeFieldValue(size: number, relative: RelativeSize | null): number {
  return panelNumber(relative?.percent ?? size)
}

/**
 * The state and menu of one size field: its sizing, the share it edits when the axis is
 * relative, and the sizing, basis, and limit entries its menu offers.
 */
export function useSizeAxisField(axis: () => LayoutAxis) {
  const ctx = useLayoutControlsContext()
  const panels = useMessages('panels')

  const isWidth = () => axis() === 'width'
  const sizing = computed(() => (isWidth() ? ctx.widthSizing : ctx.heightSizing))
  const sizingLabel = computed(() => {
    if (sizing.value === 'HUG') return panels.value.sizingHugShort
    if (sizing.value === 'FILL') return panels.value.sizingFillShort
    return ''
  })
  /** The share a relative axis takes, which the field edits instead of the size. */
  const relative = computed(() => (isWidth() ? ctx.widthRelative : ctx.heightRelative))
  /** A relative size reads as CSS writes it: `%` of the parent, `vw` or `vh` of the viewport. */
  const relativeUnit = computed(() => {
    if (relative.value?.basis !== 'VIEWPORT') return '%'
    return isWidth() ? 'vw' : 'vh'
  })
  const value = computed(() => sizeFieldValue(ctx.node[axis()], relative.value))

  const sizingItems = computed<SizeMenuItem[]>(() =>
    (isWidth() ? ctx.widthSizingOptions : ctx.heightSizingOptions).map((option) => ({
      ...option,
      choose: () => ctx.setAxisSizing(axis(), option.value)
    }))
  )
  /** Where a relative axis takes its share from, offered when there is more than one place. */
  const basisItems = computed<SizeMenuItem[]>(() => {
    const share = relative.value
    if (!share || ctx.relativeBases.length < 2) return []
    return ctx.relativeBases.map((basis) => ({
      value: `basis-${basis}`,
      label:
        basis === 'VIEWPORT'
          ? panels.value.relativeBasisTopLevelFrame
          : panels.value.relativeBasisParent,
      checked: share.basis === basis,
      choose: () => ctx.setRelativeBasis(axis(), basis)
    }))
  })
  const limitItems = computed<SizeMenuItem[]>(() => {
    const m = panels.value
    const limits = isWidth()
      ? ([
          ['minWidth', m.addMinWidth, m.removeMinWidth],
          ['maxWidth', m.addMaxWidth, m.removeMaxWidth]
        ] as const)
      : ([
          ['minHeight', m.addMinHeight, m.removeMinHeight],
          ['maxHeight', m.addMaxHeight, m.removeMaxHeight]
        ] as const)
    return limits.map(([prop, addLabel, removeLabel]) => {
      const set = ctx.node[prop] != null
      return {
        value: `${set ? 'remove' : 'add'}-${prop}`,
        label: set ? removeLabel : addLabel,
        choose: () => (set ? ctx.removeSizeLimit(prop) : ctx.addSizeLimit(prop))
      }
    })
  })

  function select(value: unknown) {
    const items = [...sizingItems.value, ...basisItems.value, ...limitItems.value]
    items.find((item) => item.value === value)?.choose()
  }

  function update(value: number) {
    if (relative.value) ctx.updateRelativePercent(axis(), value)
    else ctx.updateAxisSize(axis(), value)
  }

  return {
    ctx,
    sizing,
    sizingLabel,
    relative,
    relativeUnit,
    value,
    sizingItems,
    basisItems,
    limitItems,
    select,
    update
  }
}
