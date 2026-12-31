/**
 * A theme at work in a small editor window: a toolbar, a layer list with a selected row, the canvas
 * with a selected frame, an open menu, and a tooltip, and the Design panel beside them.
 */
export default {
  slots: {
    root: "flex h-80 w-full min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-canvas text-xs text-surface [font-family:var(--font-interface),'OpenPencil_Interface',Inter,system-ui,sans-serif]",
    toolbar: 'flex h-9 shrink-0 items-center gap-0.5 border-b border-border bg-panel px-1.5',
    toolbarEnd: 'ms-auto flex items-center gap-1.5',
    body: 'flex min-h-0 flex-1',
    layers: 'flex w-36 shrink-0 flex-col border-e border-border bg-panel',
    rows: 'flex flex-col gap-px px-1.5',
    row: 'flex h-6 items-center gap-1.5 rounded px-1.5 text-surface',
    selected: 'flex h-6 items-center gap-1.5 rounded bg-panel-selected px-1.5 text-on-accent',
    child: 'flex h-6 items-center gap-1.5 rounded bg-panel-selected-muted ps-5 pe-1.5 text-surface',
    icon: 'size-3.5 shrink-0 opacity-70',
    componentIcon: 'size-3.5 shrink-0 text-component',
    canvas: 'relative min-w-0 flex-1 overflow-hidden',
    frame: 'absolute top-12 inset-s-5 h-32 w-40 bg-white shadow-sm',
    frameName: 'absolute -top-4 inset-s-0 text-3xs text-muted',
    selection: 'absolute inset-3 border border-accent',
    handle: 'absolute size-1.5 border border-accent bg-white',
    size: 'absolute -bottom-5 left-1/2 -translate-x-1/2 rounded-sm bg-accent px-1 text-3xs whitespace-nowrap text-on-accent',
    menu: 'absolute top-16 inset-e-3 w-36',
    tooltip: 'absolute top-1 inset-s-3',
    design: 'flex w-44 shrink-0 flex-col border-s border-border bg-panel',
    fields: 'grid grid-cols-2 gap-1.5',
    fill: 'flex items-center gap-1.5'
  }
} as const
