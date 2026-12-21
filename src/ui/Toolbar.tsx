import { useRef } from 'react';
import { t } from '../i18n';
import { useStore, type GenericsMode } from '../store/store';
import { viewport } from '../render/viewport';
import { exampleFiles, readFiles, type PickedFile } from '../project/load';

const GENERICS_MODES: GenericsMode[] = ['off', 'changed', 'all'];

export function Toolbar() {
  const project = useStore((s) => s.project);
  const showGlue = useStore((s) => s.showGlue);
  const showTree = useStore((s) => s.showTree);
  const genericsMode = useStore((s) => s.genericsMode);
  const layout = useStore((s) => s.layout);
  const { loadSources, setShowGlue, setShowTree, setGenericsMode } = useStore.getState();
  const filesRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  const onFiles = (list: FileList | null, name: string) => {
    if (!list?.length) return;
    void loadPicked(
      Array.from(list, (file): PickedFile => ({ file, path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name })),
      name,
    );
  };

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
          onFiles(e.target.files, 'files');
          e.target.value = '';
        }}
      />
      <input
        ref={dirRef}
        type="file"
        hidden
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => {
          onFiles(e.target.files, 'folder');
          e.target.value = '';
        }}
      />
      {project && (
        <>
          <span className="sep" />
          <button
            className={showTree ? 'on' : undefined}
            aria-pressed={showTree}
            onClick={() => setShowTree(!showTree)}
            title={t('toolbar.treeTitle')}
          >
            {t('toolbar.tree')}
          </button>
          <label title={t('toolbar.genericsTitle')}>
            {t('toolbar.generics')}{' '}
            <select value={genericsMode} onChange={(e) => setGenericsMode(e.target.value as GenericsMode)}>
              {GENERICS_MODES.map((m) => (
                <option key={m} value={m}>
                  {t(`toolbar.generics.${m}`)}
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

/** read picked or dropped files, then load them as a project */
export async function loadPicked(list: PickedFile[], name: string): Promise<void> {
  const { loadSources, setMessage } = useStore.getState();
  const files = await readFiles(list);
  if (!files.length) {
    setMessage(t('status.noVhdl'));
    return;
  }
  const root = files[0].path.includes('/') ? files[0].path.split('/')[0] : name;
  loadSources(root, files);
}
