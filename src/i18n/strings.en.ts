/**
 * All user-interface texts. Add a translation by copying this object (e.g. strings.tr.ts)
 * with the same keys and registering it in ./index.ts.
 * `{name}` placeholders are filled by t().
 */
export const en = {
  appName: 'VHDL Structural Viewer',
  'toolbar.openFiles': 'Open files…',
  'toolbar.openFolder': 'Open folder…',
  'toolbar.example': 'Load example',
  'toolbar.top': 'Top',
  'toolbar.level': 'Level',
  'toolbar.glue': 'Glue logic',
  'toolbar.fit': 'Fit',
  'toolbar.zoomIn': 'Zoom in',
  'toolbar.zoomOut': 'Zoom out',
  'toolbar.fitTitle': 'Fit diagram to window (F)',

  'status.noProject': 'No design loaded',
  'status.parsing': 'Parsing {count} files…',
  'status.layout': 'Computing layout…',
  'status.ready': '{files} files · {blocks} blocks · {nets} nets · layout {ms} ms',
  'status.layoutError': 'Layout failed: {error}',
  'status.noVhdl': 'No VHDL files (.vhd, .vhdl) in the selection',
  'status.noTop': 'No top-level entity found',

  'empty.title': 'Open a VHDL design',
  'empty.body': 'Select one or more .vhd files or a project folder. Files are read locally and never modified or uploaded.',
  'empty.example': 'or load the bundled example project',

  'net.title': 'Net',
  'net.none': 'Click a wire, net label or port to inspect a net. Ctrl+click adds more nets in different colors, Esc clears.',
  'net.type': 'Type',
  'net.width': 'Width',
  'net.kind.port': 'entity port',
  'net.kind.signal': 'signal',
  'net.kind.alias': 'alias',
  'net.clock': 'clock',
  'net.reset': 'reset',
  'net.drivers': 'Drivers ({count})',
  'net.loads': 'Loads ({count})',
  'net.bidir': 'Bidirectional ({count})',
  'net.noDriver': 'no driver',
  'net.noLoad': 'no load',
  'net.boundary': 'port',
  'net.highlighted': 'Highlighted nets',
  'net.clear': 'Clear (Esc)',
  'net.remove': 'Remove',
  'net.declared': 'Declared at {loc}',

  'level.summary': '{blocks} blocks, {nets} nets, {frames} generate frames',
  'level.blackBox': 'black box',
  'level.glue': 'glue',
} as const;

export type StringKey = keyof typeof en;
