import { describe, expect, it } from 'vitest';
import ELK from 'elkjs/lib/elk.bundled.js';
import { elaborate } from '../src/elaborate';
import { parseExamples } from './helpers';
import {
  chooseSettings,
  defaultSettings,
  FILE_FORMAT,
  loadLocal,
  parseProjectFile,
  sanitizeSettings,
  saveLocal,
  serializeProjectFile,
} from '../src/settings/settings';
import { clockDomains } from '../src/store/domains';
import { buildElkGraph, nodeId } from '../src/layout/buildElkGraph';
import { extractLayout } from '../src/layout/extract';
import { approxMeasure } from '../src/layout/geometry';
import { applyManual, portNode } from '../src/layout/manual';
import { DEFAULT_CLOCK_SOURCE_PATTERNS, DEFAULT_INTERFACE_PREFIXES } from '../src/layout/rules';
import { storageKeyFor } from '../src/store/store';

const result = elaborate(parseExamples());

describe('project settings file', () => {
  it('round-trips through .vhdviz.json', () => {
    const s = defaultSettings();
    s.view.colorMode = 'domains';
    s.colors.entity['uart_core'] = '#ffdeeb';
    s.colors.instance['top_soc/u_regs'] = '#d3f9d8';
    s.positions['top_soc'] = { 'b:u_regs': [120, 340] };
    s.bundles['top_soc'] = ['u_regs|s_axi_'];
    s.rules.interfaces = ['s_axi_', 'my_bus_'];
    const text = serializeProjectFile('examples', s, new Date('2026-01-02T03:04:05Z'));
    const f = parseProjectFile(text);
    expect(JSON.parse(text).format).toBe(FILE_FORMAT);
    expect(f.project).toBe('examples');
    expect(f.savedAt).toBe(Date.parse('2026-01-02T03:04:05Z'));
    expect(f.settings).toEqual(s);
    expect(f.warnings).toEqual([]);
  });

  it('rejects files that are not project files', () => {
    expect(() => parseProjectFile('nope')).toThrow(/JSON/);
    expect(() => parseProjectFile('{"a":1}')).toThrow(/project file/);
  });

  it('keeps the valid parts of a damaged file and reports the rest', () => {
    const warnings: string[] = [];
    const s = sanitizeSettings(
      {
        rules: { clockPatterns: 'clk', interfaces: ['a_'] },
        view: { bundles: 'yes', regions: false, colorMode: 'rainbow' },
        colors: { entity: { a: '#123456', b: 'red' } },
        positions: { top: { 'b:x': [1, 2], 'b:y': [1] } },
        unknown: 1,
      },
      (m) => warnings.push(m),
    );
    expect(s.rules.clockPatterns).toEqual(defaultSettings().rules.clockPatterns);
    expect(s.rules.interfaces).toEqual(['a_']);
    expect(s.view.bundles).toBe(true);
    expect(s.view.regions).toBe(false);
    expect(s.view.colorMode).toBe('blocks');
    expect(s.colors.entity).toEqual({ a: '#123456' });
    expect(s.positions).toEqual({ top: { 'b:x': [1, 2] } });
    expect(warnings.length).toBe(5);
  });

  it('prefers the newer of browser storage and project file', () => {
    const a = defaultSettings();
    const b = defaultSettings();
    b.view.regions = false;
    const file = { settings: b, savedAt: 2000, warnings: [] };
    expect(chooseSettings({ settings: a, savedAt: 1000 }, file).from).toBe('file');
    expect(chooseSettings({ settings: a, savedAt: 3000 }, file).from).toBe('local');
    expect(chooseSettings(undefined, undefined).from).toBe('default');
  });

  it('stores per project in localStorage', () => {
    const mem = new Map<string, string>();
    const g = globalThis as { localStorage?: unknown };
    const prev = g.localStorage;
    g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) };
    try {
      const s = defaultSettings();
      s.view.clockLabels = false;
      expect(saveLocal('proj', s, 42)).toBe(true);
      expect(loadLocal('proj')).toEqual({ settings: s, savedAt: 42 });
      expect(loadLocal('other')).toBeUndefined();
    } finally {
      g.localStorage = prev;
    }
  });

  it('keys loose files by their names, folders by name', () => {
    const f = (p: string) => ({ path: p, text: '' });
    expect(storageKeyFor('myproj', [f('myproj/a.vhd')])).toBe('myproj');
    expect(storageKeyFor('files', [f('b.vhd'), f('a.vhd')])).toBe(storageKeyFor('files', [f('a.vhd'), f('b.vhd')]));
    expect(storageKeyFor('files', [f('a.vhd')])).not.toBe(storageKeyFor('files', [f('c.vhd')]));
  });
});

describe('clock domains', () => {
  it('follows a clock up to where it is produced', () => {
    const d = clockDomains(result);
    const top = d.level('top_soc');
    const sys = top.net.get('clk_sys')!;
    expect(sys).toBe('top_soc::clk_sys');
    // the same clock inside u_uart and its sub-blocks
    expect(d.level('top_soc/u_uart').net.get('clk')).toBe(sys);
    expect(d.level('top_soc/u_uart/u_tx').net.get('clk')).toBe(sys);
    expect(d.level('top_soc/u_stream/g_taps/u_tap').net.get('clk')).toBe(sys);
    // blocks clocked by it; data nets driven by them
    expect(top.block.get('u_regs')).toEqual([sys]);
    expect(top.net.get('ctrl_enable')).toBe(sys);
    // the generator runs on the board clock, a different domain
    expect(top.block.get('u_clk_rst')?.[0]).not.toBe(sys);
    expect(new Set([...d.all.values()].map((x) => x.color)).size).toBe(d.all.size);
    expect(top.used.map((x) => x.name)).toContain('clk_sys');
  });
});

describe('manual positions', () => {
  it('moves a node, re-routes its wires and refits frames and regions', async () => {
    const lv = result.levels['top_soc/u_stream'];
    const b = buildElkGraph(
      lv,
      { showGlue: true, clockLabels: true, bundles: true, regions: true, interfaces: DEFAULT_INTERFACE_PREFIXES, clockSources: DEFAULT_CLOCK_SOURCE_PATTERNS },
      approxMeasure,
    );
    const auto = extractLayout(lv, b, await new ELK().layout(b.graph), approxMeasure);
    const tap = auto.nodes.find((n) => n.id === nodeId.block('g_taps.u_tap'))!;
    expect(applyManual(auto, undefined)).toBe(auto);
    expect(applyManual(auto, { [tap.id]: [tap.x, tap.y] })).toBe(auto);
    const moved = applyManual(auto, { [tap.id]: [tap.x + 300, tap.y + 200] });
    const t2 = moved.nodes.find((n) => n.id === tap.id)!;
    expect([t2.x, t2.y]).toEqual([tap.x + 300, tap.y + 200]);
    // other nodes keep their identity, ports move with the node
    for (const n of moved.nodes) if (n.id !== tap.id) expect(n).toBe(auto.nodes.find((x) => x.id === n.id));
    for (const p of moved.ports.filter((x) => x.nodeId === tap.id)) {
      const o = auto.ports.find((x) => x.id === p.id)!;
      expect([p.x - o.x, p.y - o.y]).toEqual([300, 200]);
    }
    // wires touching it start / end on its ports and are orthogonal
    const portAt = new Map(moved.ports.map((p) => [p.id, p]));
    for (const e of moved.edges) {
      if (portNode(e.src) !== tap.id && portNode(e.dst) !== tap.id) continue;
      const pts = e.paths.flat();
      const s = portAt.get(e.src)!;
      const t = portAt.get(e.dst)!;
      expect(pts[0]).toEqual([s.x, s.y]);
      expect(pts.at(-1)).toEqual([t.x, t.y]);
      for (const path of e.paths) for (let i = 1; i < path.length; i++) expect(path[i][0] === path[i - 1][0] || path[i][1] === path[i - 1][1]).toBe(true);
    }
    // the generate frame grows around the moved block
    const f = moved.frames.find((x) => x.id === 'g_taps')!;
    expect(f.x + f.w).toBeGreaterThanOrEqual(t2.x + t2.w);
    expect(f.y + f.h).toBeGreaterThanOrEqual(t2.y + t2.h);
    expect(moved.width).toBeGreaterThanOrEqual(f.x + f.w);
  });
});
