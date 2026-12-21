import { useRef } from 'react';
import { t } from '../i18n';
import { levelList, useStore } from '../store/store';
import { viewport } from '../render/viewport';
import { exampleFiles, readFiles } from '../project/load';

export function Toolbar() {
  const project = useStore((s) => s.project);
  const levelPath = useStore((s) => s.levelPath);
  const showGlue = useStore((s) => s.showGlue);
  const layout = useStore((s) => s.layout);
  const { loadSources, setLevel, setTop, setShowGlue, setMessage } = useStore.getState();
  const filesRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  const onFiles = async (list: FileList | null, name: string) => {
    if (!list?.length) return;
    const files = await readFiles(Array.from(list));
    if (!files.length) {
      setMessage(t('status.noVhdl'));
      return;
    }
    const root = files[0].path.includes('/') ? files[0].path.split('/')[0] : name;
    loadSources(root, files);
  };

  const levels = levelList(project?.result.hierarchy);
  const tops = project?.result.design.tops ?? [];
  const fit = () => layout && viewport.fit({ x: 0, y: 0, w: layout.width, h: layout.height }, true);

  return (
    <header className="toolbar">
      <span className="app-name">{t('appName')}</span>
      <button onClick={() => filesRef.current?.click()}>{t('toolbar.openFiles')}</button>
      <button onClick={() => dirRef.current?.click()}>{t('toolbar.openFolder')}</button>
      <button onClick={() => loadSources('examples', exampleFiles())}>{t('toolbar.example')}</button>
      <input
        ref={filesRef}
        type="file"
        multiple
        accept=".vhd,.vhdl,.vho,.vht"
        hidden
        onChange={(e) => {
          void onFiles(e.target.files, 'files');
          e.target.value = '';
        }}
      />
      <input
        ref={dirRef}
        type="file"
        hidden
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => {
          void onFiles(e.target.files, 'folder');
          e.target.value = '';
        }}
      />
      {project && (
        <>
          <span className="sep" />
          {tops.length > 1 && (
            <label>
              {t('toolbar.top')}{' '}
              <select value={project.result.hierarchy?.entity.toLowerCase()} onChange={(e) => setTop(e.target.value)}>
                {tops.map((k) => (
                  <option key={k} value={k}>
                    {project.result.design.entities[k]?.name ?? k}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {t('toolbar.level')}{' '}
            <select value={levelPath} onChange={(e) => setLevel(e.target.value)}>
              {levels.map((l) => (
                <option key={l.path} value={l.path}>
                  {'\u00a0\u00a0'.repeat(l.depth) + l.label}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={showGlue} onChange={(e) => setShowGlue(e.target.checked)} /> {t('toolbar.glue')}
          </label>
          <span className="sep" />
          <button onClick={fit} title={t('toolbar.fitTitle')}>
            {t('toolbar.fit')}
          </button>
          <button onClick={() => viewport.zoomCenter(1.25)} title={t('toolbar.zoomIn')} aria-label={t('toolbar.zoomIn')}>
            +
          </button>
          <button onClick={() => viewport.zoomCenter(0.8)} title={t('toolbar.zoomOut')} aria-label={t('toolbar.zoomOut')}>
            −
          </button>
        </>
      )}
    </header>
  );
}
