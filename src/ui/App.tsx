import { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n';
import { currentLevel, useStore } from '../store/store';
import { Diagram } from '../render/Diagram';
import { viewport } from '../render/viewport';
import { droppedFiles, exampleFiles } from '../project/load';
import { loadPicked, Toolbar } from './Toolbar';
import { NetPanel } from './NetPanel';
import { BlockPanel } from './BlockPanel';
import { HierarchyTree } from './HierarchyTree';
import { Breadcrumb } from './Breadcrumb';
import { LevelGenerics } from './LevelGenerics';
import { SourcePanel } from './SourcePanel';
import { ProblemsPanel, SevIcon } from './ProblemsPanel';
import { SearchDialog } from './SearchDialog';
import { collectProblems, problemCounts } from '../store/problems';

export function App() {
  const project = useStore((s) => s.project);
  const layout = useStore((s) => s.layout);
  const level = useStore(currentLevel);
  const layoutState = useStore((s) => s.layoutState);
  const layoutError = useStore((s) => s.layoutError);
  const message = useStore((s) => s.message);
  const showTree = useStore((s) => s.settings.view.showTree);
  const selectedBlock = useStore((s) => s.selectedBlock);
  const [dropping, setDropping] = useState(false);
  const source = useStore((s) => !!s.source);
  const showProblems = useStore((s) => s.showProblems);
  const showSearch = useStore((s) => s.showSearch);
  const counts = useMemo(() => (project ? problemCounts(collectProblems(project.result)) : undefined), [project]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ctrl+F / Cmd+F: our search, not the browser's page search
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'f' || e.key === 'F')) {
        if (!useStore.getState().project) return;
        e.preventDefault();
        useStore.getState().setShowSearch(true);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const st = useStore.getState();
      if (e.key === 'Escape') {
        if (st.highlights.length) st.clearHighlights();
        else st.selectBlock(undefined);
      }
      if (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowLeft')) {
        e.preventDefault();
        st.back();
      }
      if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        st.up();
      }
      if (e.key === 'Enter' && st.selectedBlock) {
        const b = currentLevel(st)?.blocks.find((x) => x.id === st.selectedBlock);
        if (b?.childPath) st.setLevel(b.childPath);
      }
      const l = st.layout;
      if (!l) return;
      if (e.key === 'f' || e.key === 'F') viewport.fit({ x: 0, y: 0, w: l.width, h: l.height }, true);
      if (e.key === '+' || e.key === '=') viewport.zoomCenter(1.25);
      if (e.key === '-') viewport.zoomCenter(0.8);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // drag & drop of files and folders anywhere on the window
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
      setDropping(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setDropping(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDropping(false);
      void droppedFiles(e.dataTransfer!).then((list) => loadPicked(list, 'dropped'));
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const block = selectedBlock ? level?.blocks.find((b) => b.id === selectedBlock) : undefined;
  const withTree = !!project && showTree;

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
    }) + (layout?.relaxed ? t('status.relaxed') : '');

  return (
    <div className="app">
      <Toolbar />
      <main
        className={`main${project ? ' with-right' : ''}${withTree ? ' with-left' : ''}${project && source ? ' with-source' : ''}${
          project && showProblems ? ' with-problems' : ''
        }`}
      >
        {withTree && <HierarchyTree />}
        <div className="center">
          {project && <Breadcrumb />}
          <div className={`stage${project ? ' with-crumbs' : ''}`}>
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
            {level && <LevelGenerics key={level.path} generics={level.generics} />}
            {layoutState === 'running' && <div className="busy">{t('status.layout')}</div>}
            {project && showSearch && <SearchDialog />}
          </div>
        </div>
        {project && source && <SourcePanel />}
        {project && showProblems && <ProblemsPanel />}
        {project && <aside className="panel right">{block ? <BlockPanel key={`${level?.path}/${block.id}`} block={block} /> : <NetPanel />}</aside>}
        {dropping && (
          <div className="dropzone">
            <div>
              <h2>{t('drop.title')}</h2>
              <p>{t('drop.body')}</p>
            </div>
          </div>
        )}
      </main>
      <footer className="statusbar">
        <span className="status-text">{status}</span>
        {counts && (
          <button
            className={`problems-toggle${showProblems ? ' on' : ''}`}
            aria-pressed={showProblems}
            onClick={() => useStore.getState().setShowProblems(!showProblems)}
            title={t('problems.toggleTitle')}
          >
            {t('problems.title')}
            <SevIcon sev="error" /> {counts.error}
            <SevIcon sev="warning" /> {counts.warning}
            <SevIcon sev="info" /> {counts.info}
          </button>
        )}
      </footer>
    </div>
  );
}
