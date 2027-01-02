export type AssetView = 'grid' | 'list'

/** What a row's height depends on: each of the three adds a line under a list item's name. */
type RowAsset = {
  id: string
  variants: readonly unknown[]
  description: string
  hasConflicts: boolean
}

type AssetRowGroup<Asset> = { pageId: string; pageName: string; assets: Asset[] }

/** A module of the project with the components of it to list, folded when it exports several. */
export type ProjectRowModule<Component> = {
  module: string
  label: string
  folder: boolean
  open: boolean
  components: Component[]
}

/**
 * A row of the panel, `height` in rem: the name of a group, a module that folds the components
 * it exports, one of the project's components, or the assets one line holds.
 */
export type AssetPanelRow<Asset, Component> = { key: string; height: number } & (
  | { kind: 'heading'; label: string }
  | { kind: 'module'; module: string; label: string; open: boolean; count: number }
  | { kind: 'component'; component: Component; detail: string; nested: boolean }
  | { kind: 'assets'; assets: Asset[] }
)

// The heights below restate the panel's classes in rem, which the virtual list counts in.
const GRID_COLUMNS = 2
/** A `leading-4` name with the room under it. */
const HEADING_HEIGHT_REM = 1.25
/** A `size-24` thumbnail, `gap-1`, and a `leading-4` name inside `p-1.5`. */
const GRID_ITEM_HEIGHT_REM = 8
const GRID_ROW_GAP_REM = 0.5
/** A list item's `size-10` thumbnail, which a name with one line under it still fits beside. */
const LIST_THUMBNAIL_HEIGHT_REM = 2.5
const LIST_NAME_HEIGHT_REM = 1
/** A `leading-3` line with its `mt-0.5`. */
const LIST_DETAIL_HEIGHT_REM = 0.875
/** A list item's `py-1`. */
const LIST_ITEM_PADDING_REM = 0.5
const LIST_ROW_GAP_REM = 0.125
/** A module or one of the project's components: a `leading-4` name inside `py-1`. */
const PROJECT_ITEM_HEIGHT_REM = 1.5
/** Under a group's last row, before the next group's name. */
const GROUP_GAP_REM = 0.75

function listItemHeight(asset: RowAsset): number {
  const details =
    Number(asset.variants.length > 0) +
    Number(asset.description !== '') +
    Number(asset.hasConflicts)
  const text = LIST_NAME_HEIGHT_REM + details * LIST_DETAIL_HEIGHT_REM
  return Math.max(LIST_THUMBNAIL_HEIGHT_REM, text) + LIST_ITEM_PADDING_REM
}

/** Gives a group's last row the room under the group in place of the room between rows. */
function closeGroup(rows: { height: number }[], rowGap: number): void {
  const last = rows.at(-1)
  if (last) last.height += GROUP_GAP_REM - rowGap
}

/**
 * The rows of a project's components under `server`, the name the group is headed with: a
 * module that exports one component is that component's row, and one that exports several is a
 * row that folds them.
 */
export function projectRows<Component extends { key: string }>(
  server: string,
  modules: readonly ProjectRowModule<Component>[]
): AssetPanelRow<never, Component>[] {
  if (modules.length === 0) return []
  const height = PROJECT_ITEM_HEIGHT_REM + LIST_ROW_GAP_REM
  const rows: AssetPanelRow<never, Component>[] = [
    { kind: 'heading', key: 'heading:project', height: HEADING_HEIGHT_REM, label: server }
  ]
  for (const { module, label, folder, open, components } of modules) {
    if (folder) {
      const count = components.length
      rows.push({ kind: 'module', key: `module:${module}`, height, module, label, open, count })
    }
    if (folder && !open) continue
    for (const component of components) {
      const detail = folder ? '' : module
      rows.push({
        kind: 'component',
        key: component.key,
        height,
        component,
        detail,
        nested: folder
      })
    }
  }
  closeGroup(rows, LIST_ROW_GAP_REM)
  return rows
}

/** The rows of the document's assets: each page's name, then its assets, two to a row in the grid. */
export function assetRows<Asset extends RowAsset>(
  groups: readonly AssetRowGroup<Asset>[],
  view: AssetView
): AssetPanelRow<Asset, never>[] {
  const grid = view === 'grid'
  const columns = grid ? GRID_COLUMNS : 1
  const rowGap = grid ? GRID_ROW_GAP_REM : LIST_ROW_GAP_REM
  const rows: AssetPanelRow<Asset, never>[] = []
  for (const group of groups) {
    rows.push({
      kind: 'heading',
      key: `heading:${group.pageId}`,
      height: HEADING_HEIGHT_REM,
      label: group.pageName
    })
    for (let at = 0; at < group.assets.length; at += columns) {
      const assets = group.assets.slice(at, at + columns)
      const height = (grid ? GRID_ITEM_HEIGHT_REM : listItemHeight(assets[0])) + rowGap
      rows.push({ kind: 'assets', key: assets[0].id, height, assets })
    }
    closeGroup(rows, rowGap)
  }
  return rows
}
