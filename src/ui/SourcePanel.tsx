import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { useStore } from '../store/store';
import { highlightVhdl, type HlSpan } from '../parsers/vhdl/highlight';

const LINE_H = 18;
const OVERSCAN = 30;

const hlCache = new WeakMap<object, HlSpan[][]>();

/** read-only VHDL source with syntax highlighting; the marked line is scrolled into view */
export function SourcePanel() {
  const source = useStore((s) => s.source);
  const files = useStore((s) => s.project?.files);
  const { closeSource, openSource } = useStore.getState();
  const file = files?.find((f) => f.path === source?.file);
  const lines = useMemo(() => {
    if (!file) return [];
    let l = hlCache.get(file);
    if (!l) hlCache.set(file, (l = highlightVhdl(file.text)));
    return l;
  }, [file]);

  const scroller = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ top: 0, height: 600 });
  const update = () => {
    const el = scroller.current;
    if (el) setRange({ top: el.scrollTop, height: el.clientHeight });
  };
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // bring the marked line to the upper third of the panel on every open request
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !source) return;
    el.scrollTop = source.line ? Math.max(0, (source.line - 1) * LINE_H - el.clientHeight / 3) : 0;
    update();
  }, [source?.seq, source?.file]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!source) return null;
  const first = Math.max(0, Math.floor(range.top / LINE_H) - OVERSCAN);
  const last = Math.min(lines.length, Math.ceil((range.top + range.height) / LINE_H) + OVERSCAN);
  const gutter = String(lines.length).length;

  return (
    <aside
      className="source-pane"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          closeSource();
        }
      }}
    >
      <Resizer />
      <header>
        <span className="source-title">{t('source.title')}</span>
        <select value={source.file} onChange={(e) => openSource({ file: e.target.value })} title={t('source.file')}>
          {files?.map((f) => (
            <option key={f.path} value={f.path}>
              {f.path}
            </option>
          ))}
        </select>
        {source.line && <span className="dim">:{source.line}</span>}
        <span className="dim lines">{t('source.lines', { count: lines.length })}</span>
        <button className="close" onClick={closeSource} title={t('source.close')} aria-label={t('source.close')}>
          ×
        </button>
      </header>
      {!file ? (
        <div className="note">{t('source.notLoaded')}</div>
      ) : (
        <div className="source-scroll" ref={scroller} onScroll={update} tabIndex={0}>
          <div className="source-body" style={{ height: lines.length * LINE_H, ['--gutter' as string]: `${gutter + 1}ch` }}>
            {lines.slice(first, last).map((spans, i) => {
              const n = first + i + 1;
              return (
                <div key={n} className={`sl${n === source.line ? ' mark' : ''}`} style={{ top: (n - 1) * LINE_H }} data-line={n}>
                  <span className="ln">{n}</span>
                  <code>
                    {spans.map((s, j) =>
                      s.cls === 'ws' || s.cls === 'id' || s.cls === 'op' ? (
                        s.text
                      ) : (
                        <span key={j} className={`h-${s.cls}`}>
                          {s.text}
                        </span>
                      ),
                    )}
                  </code>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}

/** drag the left edge to change the panel width (kept as a CSS variable on the main area) */
function Resizer() {
  return (
    <div
      className="source-resize"
      onPointerDown={(e) => {
        const main = (e.currentTarget as HTMLElement).closest('.main') as HTMLElement | null;
        const pane = (e.currentTarget as HTMLElement).parentElement;
        if (!main || !pane) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const x0 = e.clientX;
        const w0 = pane.offsetWidth;
        const move = (ev: PointerEvent) => {
          const w = Math.max(280, Math.min(main.clientWidth - 420, w0 + x0 - ev.clientX));
          main.style.setProperty('--source-w', `${w}px`);
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    />
  );
}
