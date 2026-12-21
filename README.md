# vhdviz — VHDL structural viewer

Offline, read-only viewer that turns a VHDL project into a hierarchical, interactive block
diagram. It never writes to VHDL files and makes no network requests.

> Status: **phase 1 of 5** — parser, intermediate model, elaboration, analysis, CLI and tests.
> The browser UI (Vite + React + elkjs + SVG) starts in phase 2.

## Usage (phase 1: CLI)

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
npm test          # Vitest: lexer, evaluator, parser, elaboration, performance
npm run typecheck
```

`examples/` contains a realistic 3-level design (clock/reset generator with an MMCM black box,
AXI-Lite register bank, AXI-Stream FIR with for-generate, UART); see `examples/README.md`.
