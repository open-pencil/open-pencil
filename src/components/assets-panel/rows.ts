export type AssetView = 'grid' | 'list'

/** What a row's height depends on: each of the three adds a line under a list item's name. */
type RowAsset = {
  id: string
  variants: readonly unknown[]
  description: string
  hasConflicts: boolean
}

type AssetRowGroup<Asset> = { pageId: string; pageName: string; assets: Asset[] }

/** A page's name, or the assets one line of the panel holds; `height` is in rem. */
export type AssetRow<Asset> = { key: string; height: number; assets: Asset[]; heading?: string }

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
/** Under a page's last row, before the next page's name. */
const GROUP_GAP_REM = 0.75

function listItemHeight(asset: RowAsset): number {
  const details =
    Number(asset.variants.length > 0) +
    Number(asset.description !== '') +
    Number(asset.hasConflicts)
  const text = LIST_NAME_HEIGHT_REM + details * LIST_DETAIL_HEIGHT_REM
  return Math.max(LIST_THUMBNAIL_HEIGHT_REM, text) + LIST_ITEM_PADDING_REM
}

/** The panel's rows: each page's name, then its assets, two to a row in the grid. */
export function assetRows<Asset extends RowAsset>(
  groups: readonly AssetRowGroup<Asset>[],
  view: AssetView
): AssetRow<Asset>[] {
  const grid = view === 'grid'
  const columns = grid ? GRID_COLUMNS : 1
  const rowGap = grid ? GRID_ROW_GAP_REM : LIST_ROW_GAP_REM
  const rows: AssetRow<Asset>[] = []
  for (const group of groups) {
    rows.push({
      key: `heading:${group.pageId}`,
      height: HEADING_HEIGHT_REM,
      heading: group.pageName,
      assets: []
    })
    for (let at = 0; at < group.assets.length; at += columns) {
      const assets = group.assets.slice(at, at + columns)
      const last = at + columns >= group.assets.length
      const height = grid ? GRID_ITEM_HEIGHT_REM : listItemHeight(assets[0])
      rows.push({ key: assets[0].id, height: height + (last ? GROUP_GAP_REM : rowGap), assets })
    }
  }
  return rows
}
