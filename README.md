# vhdviz — VHDL structural viewer

Offline, read-only viewer that turns a VHDL project into a hierarchical, interactive block
diagram. It never writes to VHDL files and makes no network requests.

> Status: **all 5 phases done**: parser, model, elaboration and CLI (phase 1), the diagram viewer
> (phase 2), hierarchy navigation (phase 3), layout rules, colours and persistence (phase 4), and
> the problems panel, search, source view and export (phase 5).

## Viewer

```bash
npm install
npm run build        # typecheck, dist/, dist-single/index.html, dist-cli/vhdviz.cjs
npm run dev          # development server
```

- **`dist-single/index.html`** — one self-contained file (≈1.8 MB, ELK included). Copy it to the closed
  network and open it by double-click (`file://`). A Content-Security-Policy (`connect-src 'none'`)
  blocks every network request; the layout worker is embedded as a blob.
- `dist/` — the same app as separate files, for serving from any static web server (browsers block
  ES modules loaded from `file://`, so use `dist-single` for local files).

Open **files** or a **folder** (sub-folders included) with `.vhd` / `.vhdl`, drop files or folders
onto the window, or load the built-in example. If several entities could be the top, choose one at
the top of the hierarchy panel.

| Action | How |
| --- | --- |
| Open a lower level | double-click a block, click it in the **hierarchy** tree, or select it and press `Enter` |
| Go back / up | `←` / `↑` in the breadcrumb bar, `Backspace` or `Alt+←` / `Alt+↑`; breadcrumb entries jump directly |
| Follow a net down | double-click a block's port, or **↘ into …** in the net panel: opens the block and lights the net inside |
| Follow a net up | double-click a border pin, or **↗ up to …** in the net panel |
| Instance details | click a block: entity, architecture, source line, all generics (defaults faded), ports |
| Generics on blocks | **View ▾ → Generics**: hidden / set in the generic map / all (defaults faded) |
| Zoom / pan | mouse wheel (zooms at the cursor) / drag; `+` `-`; `F` or **Fit**; mini map: click or drag |
| Highlight a net | click a wire, a net label or a port; the net blinks, then stays lit |
| More nets, other colours | `Ctrl`+click (`Cmd` on macOS); remove one from the chips in the net panel |
| Clear highlights | `Esc` |
| Drivers / loads | net panel on the right; click an entry to bring that port into view |
| Glue logic | **View ▾ → Glue logic** shows or hides process / assignment blocks |
| Move a block | drag it by its body; **Auto layout** forgets the hand placements of this level |
| AXI bundle | click: light all its nets; double-click: expand / collapse; or use the instance panel |
| Block colour | instance panel → **Colour**: palette or free colour, for this instance or all instances of the entity |
| Clock domains | **View ▾ → Colours → Clock domains**: nets and blocks tinted by clock, with a legend |
| Rules, project file | **Settings…** in the toolbar |
| Search | `Ctrl+F` (`Cmd+F`) or **Search**: instances, entities, nets and ports of every level; `↑` `↓` `Enter` opens the level and zooms to the result |
| Source code | right-click a block, port, pin, wire or the background → *Show instance in source*, *Show entity / port / signal declaration*; or click a `file:line` link |
| Problems | **Problems** button in the status bar (with error / warning / note counts) |
| Export | **Export ▾**: the current level as SVG or PNG (whole level or only the visible area), hierarchy / instances / nets as CSV |

Buses are drawn thick with `[msb:lsb]` labels, open ports with a red ×, constant ties with a dot
and the constant as label, generate frames with their header and a `×N` badge for for-generate.
Blocks with a level below carry a small stacked-sheets mark. Black boxes (IP cores, missing
entities) are dashed and cannot be opened. IP synthesis stubs (`*_stub.vhdl`, recognised by a
`syn_black_box` / `black_box` attribute or an empty architecture named `stub`) are black boxes too:
their ports come from the stub, but they have no level of their own and no warnings. The generic values a level was elaborated with are listed
in a collapsible card over the diagram. Hovering a port, pin, block or wire shows a tooltip (type,
width, comment, connected expression, source line). Returning to a level restores its last view.

### Layout rules (phase 4)

- **Clock / reset detection:** port and signal names are matched against a regex list (case-insensitive;
  defaults such as `clk`, `*_clk`, `aclk`, `rst`, `*_rst_n`, `aresetn`). Signals used in
  `rising_edge()` / `falling_edge()` count as clocks too. Clock-producing blocks (MMCM, PLL, `clk_wiz`,
  clock/reset generators and synchronisers, plus every block that drives a clock or reset net) are
  found by name regexes or by what they drive.
- **Placement:** clock / reset border pins are stacked at the top of the input column, and clock
  generators sit in the first layer at the top left. With **View ▾ → Clock / reset as labels** (on
  by default), clock and reset nets with three or more ends, and every net a clock generator drives,
  are not drawn as wires. Each end gets a yellow flag with the net name, so the clock tree no longer
  crosses the whole diagram. Clicking a flag still lights the whole net.
- **Port order inside a block:** clock, then reset, then interface groups in order of first
  appearance, then the remaining ports in source order. A thin separator line marks each group.
- **Interfaces:** ports sharing a configured prefix (`s_axi_`, `m_axi_`, `s_axis_`, `m_axis_`, `spi_`,
  `uart_`, `ddr_`, `eth_`…; `*` matches letters / digits) form a group. AXI4, AXI4-Lite and AXI-Stream
  groups are recognised from their signal names. They are drawn **collapsed** as one thick bundle
  port with its signal count; double-click a bundle to expand it. Blocks connected through the same
  interface are laid out in one shaded **region** (**View ▾ → Interface regions**).
- **Manual placement:** a dragged block keeps its position, and its wires are re-routed orthogonally.
  The other blocks keep the automatic layout. **Auto layout** returns the level to the computed placement.

A clock generator only goes into the first layer when every wire into it comes from an input pin
(ELK rejects anything else, e.g. a clocking wizard driving a reset generator). If ELK still refuses
a level's placement hints, the level is laid out again without them, and the status bar says so.

Limitation: with clock labels switched off, ELK's crossing minimisation decides the vertical order
of the first layer, so a clock generator that feeds many blocks is not always forced to the top.

### Problems, search, source, export (phase 5)

- **Problems panel** (bottom): parse problems and skipped sections, configurations, missing entities
  (black boxes), component vs entity mismatches (names, directions, types), unknown formals,
  open or unassociated inputs, undriven, multi-driven and unused signals. Filter by severity,
  category and text. Clicking a problem opens its level and selects the block, port or net.
  A problem with nothing drawn (an unused signal) opens its source line instead.
- **CDC hints** (optional category): a data net driven in one clock domain and read by a block
  clocked only by another domain. Blocks with several clocks (synchronisers, async FIFOs) are
  assumed to handle the crossing. This is a heuristic based on the clock-domain tracing of phase 4.
- **Search** ranks exact names first, then prefixes, word starts and substrings. `*` is a wildcard,
  and block ports also match as `instance.port`. Results can be limited to one kind or to the
  current level.
- **Source panel** (right, resizable): the file with syntax highlighting from the parser's own lexer
  and line numbers, with the line marked. Every loaded file can be picked. It is read-only, like
  the whole viewer.
- **SVG / PNG** export the level as drawn: colours, collapsed bundles, hand placements and
  highlights included, without blinking. The SVG embeds its styles and opens in any browser or
  vector editor. The PNG is rendered at 2× and scaled down to stay within browser canvas limits.
  PDF is not included; print the SVG from a browser if needed.
- **CSV** (UTF-8 with BOM, RFC 4180 quoting): hierarchy (path, depth, instance, entity,
  architecture, black box, generics with evaluated values, file:line), instances of all levels,
  and nets of all levels (type, width, clock / reset, drivers, loads).

### Settings and persistence

Everything you change (rules, view options, colours, hand placements, expanded bundles) is saved
per project in the browser's `localStorage` and restored when the same folder is opened again.
**Settings… → Save project file** writes it to `<project>.vhdviz.json`. When you open a folder
that contains a `*.vhdviz.json`, or load one with **Load project file**, its settings are used;
the newer of the file and the stored copy wins. Invalid entries in a file are skipped with a
warning. The viewer never writes to VHDL files: the project file is only offered as a download.

Layout runs in a Web Worker (elkjs, layered). Levels above 80 nodes use faster ELK settings, and a
level whose driver→load chain is deeper than 24 blocks is wrapped into rows instead of one endless strip.

## CLI

```bash
npm install
npm run build:cli
node dist-cli/vhdviz.cjs examples -o design.json      # whole folder, recursive
node dist-cli/vhdviz.cjs a.vhd b.vhd --top my_top     # selected files, explicit top
node dist-cli/vhdviz.cjs examples --list-tops         # top-level candidates
node dist-cli/vhdviz.cjs examples --csv out/design    # out/design-{hierarchy,instances,nets}.csv
```

`dist-cli/vhdviz.cjs` is a single self-contained file: on a closed network it only needs Node.js ≥ 18
(no `node_modules`). Diagnostics are printed to stderr as `file:line:col: severity: message [code]`.

JSON output: `design` (entity/package index, top candidates, diagnostics), `hierarchy` (instance tree
with resolved generic values) and `levels` (one view per hierarchy path: blocks, ports with width
labels and ties, generate frames, nets with driver/load connections).

## Architecture

```
src/parsers/vhdl   lexer -> error-tolerant recursive-descent parser -> ParseResult (per file)
src/model          language-independent intermediate model (plain JSON data)
src/elaborate      library index, binding, top detection, generic propagation,
                   level views (blocks / ports / nets), structural analysis
src/frontends.ts   file extension -> language frontend (add Verilog here later)
src/layout         LevelView -> ELK graph (geometry, port sides/order), worker, ELK result -> DiagramLayout;
                   rules.ts: clock sources, interface groups, AXI bundles, port order;
                   manual.ts: hand-placed blocks and their re-routed wires
src/settings       project settings: defaults, validation, .vhdviz.json format, localStorage
src/render         SVG diagram (memoized blocks/ports/nets), viewport (zoom/pan/fit), mini map
src/store          app state (zustand): project, level + history, layout, highlights, selection, settings;
                   navigation.ts: hierarchy index, breadcrumb, net mapping across levels;
                   domains.ts: clock domains traced across levels; problems.ts: Problems list + CDC hints;
                   search.ts: search index and ranking
src/export         CSV tables (shared with the CLI), standalone SVG and PNG of the diagram
src/ui             toolbar + view / export menus, settings dialog, search, problems and source panels,
                   context menu, hierarchy tree, breadcrumb, net / instance panels
src/i18n           every UI string (strings.en.ts) and t()
src/cli            vhdviz command
```

Layers only depend downwards: a future Verilog parser produces the same `ParseResult`, and
layout/render will consume only the elaborated model (`LevelView`, `HierarchyNode`).

**Why a hand-written parser instead of tree-sitter-vhdl:** the viewer needs a structural subset with
controlled error recovery (skip to `;` / matching `end`, report `file:line`, continue), the available
tree-sitter grammars differ in VHDL-2008 coverage, and a WASM grammar would add 1–2 MB to the
single-file HTML build and complicate loading from `file://`.

## Development

```bash
npm test          # Vitest: lexer, evaluator, parser, elaboration, navigation, layout, rules, settings,
                  # problems, search, highlighting, CSV, performance
npm run typecheck
```

`examples/` contains a realistic 3-level design (clock/reset generator with an MMCM black box,
AXI-Lite register bank, AXI-Stream FIR with for-generate, UART); see `examples/README.md`.

### Rendering performance notes (200 blocks / 2000 nets ≈ 43k SVG elements)

- Highlighting never touches the base diagram: a veil fades it and the lit nets are redrawn in a small
  overlay SVG, so a highlight or `Esc` costs one small React update.
- The diagram and the net panel are absolutely positioned panes. In a content-sized grid every panel
  update re-measured the diagram and forced Chrome to re-lay out the whole SVG.
- Changing the scale of an SVG transform makes Chrome re-lay out every text node, so on big levels a
  zoom gesture is previewed as a CSS transform of the `<svg>` box and the real scale is applied once
  the gesture pauses (140 ms). Pans always go straight to the SVG transform.
- Small labels are hidden below 45 % zoom with `visibility` (paint only, no layout).
- Dragging a block moves its `<g>` and rewrites only the `d` of its wires each frame; the layout is
  updated once on release (≈0.35 s at 200 blocks).
- The source panel renders only the visible lines (plus a margin), so long files scroll smoothly.
  Search and the Problems list are computed once per elaboration (≈0.1–0.3 s at 200 blocks).
- Tooltips are one HTML element resolved from `data-*` attributes by event delegation; SVG `<title>`
  elements would add one node per port.
