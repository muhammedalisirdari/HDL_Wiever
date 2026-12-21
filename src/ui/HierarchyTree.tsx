/** Left panel: instance hierarchy from the top entity; click a row to show that level. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { useStore } from '../store/store';
import { hierarchyIndex } from '../store/navigation';
import type { HierarchyNode } from '../model/types';

interface Row {
  node: HierarchyNode;
  depth: number;
}

export function HierarchyTree() {
  const project = useStore((s) => s.project);
  const levelPath = useStore((s) => s.levelPath);
  const { setLevel, setTop } = useStore.getState();
  const root = project?.result.hierarchy;
  const levels = project?.result.levels ?? {};
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const activeRef = useRef<HTMLDivElement>(null);

  // the top, the shown level and all its ancestors are expanded
  useEffect(() => {
    if (!root || !levelPath) return;
    const ix = hierarchyIndex(root);
    setOpen((prev) => {
      const next = new Set(prev);
      next.add(root.path);
      for (let p: string | undefined = levelPath; p; p = ix.parent.get(p)) next.add(p);
      return next.size === prev.size ? prev : next;
    });
  }, [root, levelPath]);

  // block body on purpose: newer browsers return a Promise from scrollIntoView, which React would
  // take for a cleanup function
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [levelPath]);

  const rows = useMemo(() => {
    const out: Row[] = [];
    const walk = (n: HierarchyNode, depth: number) => {
      out.push({ node: n, depth });
      if (open.has(n.path)) for (const c of n.children) walk(c, depth + 1);
    };
    if (root) walk(root, 0);
    return out;
  }, [root, open]);

  if (!project) return null;
  const tops = project.result.design.tops;
  const toggle = (path: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  return (
    <aside className="panel left">
      <h3>{t('tree.title')}</h3>
      {tops.length > 1 && (
        <label className="top-select">
          {t('toolbar.top')}{' '}
          <select value={root?.entity.toLowerCase()} onChange={(e) => setTop(e.target.value)}>
            {tops.map((k) => (
              <option key={k} value={k}>
                {project.result.design.entities[k]?.name ?? k}
              </option>
            ))}
          </select>
        </label>
      )}
      {!root && <p className="hint">{t('status.noTop')}</p>}
      <div className="tree" role="tree">
        {rows.map(({ node: n, depth }) => {
          const viewable = !!levels[n.path];
          const active = n.path === levelPath;
          const isOpen = open.has(n.path);
          const title = n.isBlackBox ? t('tree.blackBox') : n.inactive ? t('tree.inactive') : n.loc ? `${n.loc.file}:${n.loc.line}` : undefined;
          return (
            <div
              key={n.path}
              ref={active ? activeRef : undefined}
              role="treeitem"
              aria-selected={active}
              aria-expanded={n.children.length ? isOpen : undefined}
              className={`row${active ? ' active' : ''}${viewable ? '' : ' disabled'}${n.isBlackBox ? ' blackbox' : ''}${n.inactive ? ' inactive' : ''}`}
              style={{ paddingLeft: 4 + depth * 14 }}
              title={title}
              onClick={() => viewable && setLevel(n.path)}
            >
              <button
                className="twist"
                aria-label={isOpen ? t('tree.collapse') : t('tree.expand')}
                style={{ visibility: n.children.length ? 'visible' : 'hidden' }}
                onClick={(e) => {
                  e.stopPropagation();
                  toggle(n.path);
                }}
              >
                {isOpen ? '▾' : '▸'}
              </button>
              <span className="inst">{depth ? n.instLabel : n.entity}</span>
              {depth > 0 && <span className="ent">{n.entity}</span>}
              {n.replication !== undefined && (
                <span className="badge" title={t('tree.replicated', { count: n.replication })}>
                  ×{n.replication}
                </span>
              )}
              {n.isBlackBox && <span className="bb">{t('level.blackBox')}</span>}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
