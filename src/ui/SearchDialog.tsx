import { useEffect, useMemo, useRef, useState } from 'react';
import { t, type StringKey } from '../i18n';
import { useStore } from '../store/store';
import { search, searchIndex, type SearchHit, type SearchKind } from '../store/search';

const KINDS: SearchKind[] = ['instance', 'entity', 'net', 'port'];
const LIMIT = 200;

/** level path without the top entity, for the result rows */
const shortPath = (p: string) => (p.includes('/') ? p.split('/').slice(1).join('/') : p);

/** Ctrl+F: find an instance, entity, net or port anywhere in the design and zoom to it */
export function SearchDialog() {
  const project = useStore((s) => s.project);
  const levelPath = useStore((s) => s.levelPath);
  const { setShowSearch, reveal } = useStore.getState();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SearchKind | 'all'>('all');
  const [here, setHere] = useState(false);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const items = useMemo(() => (project ? searchIndex(project.result) : []), [project]);
  const { hits, total } = useMemo(
    () => search(items, query, { kinds: kind === 'all' ? undefined : [kind], path: here ? levelPath : undefined, limit: LIMIT }),
    [items, query, kind, here, levelPath],
  );
  useEffect(() => setSel(0), [query, kind, here]);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const close = () => setShowSearch(false);
  const choose = (h: SearchHit | undefined) => {
    if (!h) return;
    reveal(h.target);
    close();
  };

  return (
    <div
      className="search-box"
      role="dialog"
      aria-label={t('search.title')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSel((i) => Math.min(hits.length - 1, i + 1));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSel((i) => Math.max(0, i - 1));
        } else if (e.key === 'Enter') {
          e.preventDefault();
          choose(hits[sel]);
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <input
        ref={input}
        type="search"
        value={query}
        placeholder={t('search.placeholder')}
        onChange={(e) => setQuery(e.target.value)}
        spellCheck={false}
        autoComplete="off"
      />
      <div className="search-opts">
        {(['all', ...KINDS] as const).map((k) => (
          <button key={k} className={`kchip${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>
            {t(`search.kind.${k}` as StringKey)}
          </button>
        ))}
        <label>
          <input type="checkbox" checked={here} onChange={(e) => setHere(e.target.checked)} /> {t('search.thisLevel')}
        </label>
        <span className="spacer" />
        {query.trim() && <span className="dim">{total > hits.length ? t('search.more', { shown: hits.length, total }) : t('search.count', { total })}</span>}
      </div>
      {query.trim() && (
        <div className="search-results" ref={list} role="listbox">
          {!hits.length && <div className="note">{t('search.none')}</div>}
          {hits.map((h, i) => (
            <div
              key={`${h.kind}|${h.where}|${h.name}|${i}`}
              data-i={i}
              role="option"
              aria-selected={i === sel}
              className={`sres${i === sel ? ' sel' : ''}`}
              onMouseEnter={() => setSel(i)}
              onClick={() => choose(h)}
            >
              <span className={`skind ${h.kind}`}>{t(`search.badge.${h.kind}` as StringKey)}</span>
              <span className="sname">{h.name}</span>
              <span className="sdetail">{h.detail}</span>
              <span className="swhere">{shortPath(h.where)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="search-hint dim">{t('search.hint')}</div>
    </div>
  );
}
