export function Swatch({
  gap = 8,
  accent = '#0090ff',
  size = 'sm',
  title = ''
}: {
  /**
   * Space between items
   * @min 0
   * @max 64
   * @step 4
   * @unit px
   */
  gap?: number
  /**
   * @control color
   * @label Accent colour
   */
  accent?: string
  /**
   * @option sm Small
   * @option lg Large size
   */
  size?: 'sm' | 'lg'
  /**
   * @placeholder Type a title
   * @control slider
   * @max much
   */
  title?: string
}) {
  return (
    <div data-size={size} style={{ gap, color: accent }}>
      {title}
    </div>
  )
}
