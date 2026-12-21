import { useEffect } from 'react';
import { t } from '../i18n';
import { currentLevel, useStore } from '../store/store';
import { Diagram } from '../render/Diagram';
import { viewport } from '../render/viewport';
import { exampleFiles } from '../project/load';
import { Toolbar } from './Toolbar';
import { NetPanel } from './NetPanel';

export function App() {
  const project = useStore((s) => s.project);
  const layout = useStore((s) => s.layout);
  const level = useStore(currentLevel);
  const layoutState = useStore((s) => s.layoutState);
  const layoutError = useStore((s) => s.layoutError);
  const message = useStore((s) => s.message);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') useStore.getState().clearHighlights();
      const l = useStore.getState().layout;
      if (!l) return;
      if (e.key === 'f' || e.key === 'F') viewport.fit({ x: 0, y: 0, w: l.width, h: l.height }, true);
      if (e.key === '+' || e.key === '=') viewport.zoomCenter(1.25);
      if (e.key === '-') viewport.zoomCenter(0.8);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  let status: string;
  if (message) status = message;
  else if (!project) status = t('status.noProject');
  else if (!project.result.hierarchy) status = t('status.noTop');
  else if (layoutState === 'running') status = t('status.layout');
  else if (layoutState === 'error') status = t('status.layoutError', { error: layoutError ?? '' });
  else
    status = t('status.ready', {
      files: project.files.length,
      blocks: level?.blocks.length ?? 0,
      nets: level?.nets.length ?? 0,
      ms: Math.round(layout?.elkMs ?? 0),
    });

  return (
    <div className="app">
      <Toolbar />
      <main className={`main${project ? ' with-right' : ''}`}>
        <div className="center">
          {layout && level && layout.path === level.path ? (
            <Diagram layout={layout} level={level} />
          ) : (
            !project && (
              <div className="empty">
                <h2>{t('empty.title')}</h2>
                <p>{t('empty.body')}</p>
                <button className="link" onClick={() => useStore.getState().loadSources('examples', exampleFiles())}>
                  {t('empty.example')}
                </button>
              </div>
            )
          )}
          {layoutState === 'running' && <div className="busy">{t('status.layout')}</div>}
        </div>
        {project && <NetPanel />}
      </main>
      <footer className="statusbar">{status}</footer>
    </div>
  );
}
