# vhdviz — VHDL structural viewer

Offline, read-only viewer that turns a VHDL project into a hierarchical, interactive block
diagram. It never writes to VHDL files and makes no network requests.

> Status: **phase 3 of 5** — parser, model, elaboration and CLI (phase 1), the diagram viewer
> (phase 2) and hierarchy navigation (phase 3). Layout rules, colours, persistence, the problems
> panel, search, source view and export follow.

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
| Generics on blocks | toolbar **Generics**: hidden / set in the generic map / all (defaults faded) |
| Zoom / pan | mouse wheel (zooms at the cursor) / drag; `+` `-`; `F` or **Fit**; mini map: click or drag |
| Highlight a net | click a wire, a net label or a port; the net blinks, then stays lit |
| More nets, other colours | `Ctrl`+click (`Cmd` on macOS); remove one from the chips in the net panel |
| Clear highlights | `Esc` |
| Drivers / loads | net panel on the right; click an entry to bring that port into view |
| Glue logic | toolbar checkbox shows or hides process / assignment blocks |

Buses are drawn thick with `[msb:lsb]` labels, open ports with a red ×, constant ties with a dot
and the constant as label, generate frames with their header and a `×N` badge for for-generate.
Blocks with a level below carry a small stacked-sheets mark. Black boxes (IP cores, missing
entities) are dashed and cannot be opened. The generic values a level was elaborated with are listed
in a collapsible card over the diagram. Hovering a port, pin, block or wire shows a tooltip (type,
width, comment, connected expression, source line). Returning to a level restores its last view.

Layout runs in a Web Worker (elkjs, layered). Levels above 80 nodes use faster ELK settings, and a
level whose driver→load chain is deeper than 24 blocks is wrapped into rows instead of one endless strip.

## CLI

```bash
npm install
npm run build:cli
node dist-cli/vhdviz.cjs examples -o design.json      # whole folder, recursive
node dist-cli/vhdviz.cjs a.vhd b.vhd --top my_top     # selected files, explicit top
node dist-cli/vhdviz.cjs examples --list-tops         # top-level candidates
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
src/layout         LevelView -> ELK graph (geometry, port sides/order), worker, ELK result -> DiagramLayout
src/render         SVG diagram (memoized blocks/ports/nets), viewport (zoom/pan/fit), mini map
src/store          app state (zustand): project, level + history, layout, highlights, selection;
                   navigation.ts: hierarchy index, breadcrumb, net mapping across levels
src/ui             toolbar, hierarchy tree, breadcrumb, net / instance panels, app shell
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
npm test          # Vitest: lexer, evaluator, parser, elaboration, navigation, layout, performance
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
- Tooltips are one HTML element resolved from `data-*` attributes by event delegation; SVG `<title>`
  elements would add one node per port.
