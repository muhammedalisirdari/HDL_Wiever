import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { useStore, type GenericsMode } from '../store/store';
import type { ColorMode } from '../settings/settings';
import { viewport } from '../render/viewport';
import { exampleFiles, readSelection, type PickedFile } from '../project/load';
import { SettingsDialog } from './SettingsDialog';
import { exportCsv, exportImage } from './exportActions';
import type { CsvKind } from '../export/csv';

const GENERICS_MODES: GenericsMode[] = ['off', 'changed', 'all'];
const COLOR_MODES: ColorMode[] = ['blocks', 'domains'];

export function Toolbar() {
  const project = useStore((s) => s.project);
  const showTree = useStore((s) => s.settings.view.showTree);
  const moved = useStore((s) => !!(s.levelPath && s.settings.positions[s.levelPath]));
  const layout = useStore((s) => s.layout);
  const { loadSources, setView, resetPositions } = useStore.getState();
  const filesRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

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
        accept=".vhd,.vhdl,.vho,.vht,.json"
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
            onClick={() => setView({ showTree: !showTree })}
            title={t('toolbar.treeTitle')}
          >
            {t('toolbar.tree')}
          </button>
          <ViewMenu />
          <span className="sep" />
          <button onClick={resetPositions} disabled={!moved} title={t('toolbar.autoLayoutTitle')}>
            {t('toolbar.autoLayout')}
          </button>
          <button onClick={fit} title={t('toolbar.fitTitle')}>
            {t('toolbar.fit')}
          </button>
          <button onClick={() => viewport.zoomCenter(1.25)} title={t('toolbar.zoomIn')} aria-label={t('toolbar.zoomIn')}>
            +
          </button>
          <button onClick={() => viewport.zoomCenter(0.8)} title={t('toolbar.zoomOut')} aria-label={t('toolbar.zoomOut')}>
            −
          </button>
          <span className="sep" />
          <button onClick={() => useStore.getState().setShowSearch(true)} title={t('search.title')}>
            {t('search.button')}
          </button>
          <ExportMenu />
          <span className="spacer" />
          <button onClick={() => setSettingsOpen(true)} title={t('toolbar.settingsTitle')}>
            {t('toolbar.settings')}
          </button>
        </>
      )}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </header>
  );
}

/** view options: glue, clock labels, bundles, regions, generics, colours */
function ViewMenu() {
  const view = useStore((s) => s.settings.view);
  const { setView } = useStore.getState();
  const [open, setOpen, ref] = usePopover();
  const check = (key: 'showGlue' | 'clockLabels' | 'bundles' | 'regions', label: string, title: string) => (
    <label className="check" title={title}>
      <input type="checkbox" checked={view[key]} onChange={(e) => setView({ [key]: e.target.checked })} /> {label}
    </label>
  );
  return (
    <div className="menu-wrap" ref={ref}>
      <button className={open ? 'on' : undefined} aria-expanded={open} onClick={() => setOpen(!open)} title={t('toolbar.viewTitle')}>
        {t('toolbar.view')} ▾
      </button>
      {open && (
        <div className="menu" role="menu">
          {check('showGlue', t('toolbar.glue'), t('toolbar.glueTitle'))}
          {check('clockLabels', t('toolbar.clockLabels'), t('toolbar.clockLabelsTitle'))}
          {check('bundles', t('toolbar.bundles'), t('toolbar.bundlesTitle'))}
          {check('regions', t('toolbar.regions'), t('toolbar.regionsTitle'))}
          <label title={t('toolbar.genericsTitle')}>
            {t('toolbar.generics')}
            <select value={view.genericsMode} onChange={(e) => setView({ genericsMode: e.target.value as GenericsMode })}>
              {GENERICS_MODES.map((m) => (
                <option key={m} value={m}>
                  {t(`toolbar.generics.${m}`)}
                </option>
              ))}
            </select>
          </label>
          <label title={t('toolbar.colorsTitle')}>
            {t('toolbar.colors')}
            <select value={view.colorMode} onChange={(e) => setView({ colorMode: e.target.value as ColorMode })}>
              {COLOR_MODES.map((m) => (
                <option key={m} value={m}>
                  {t(`toolbar.colors.${m}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

/** open state of a toolbar popover that closes on an outside press or Esc */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  return [open, setOpen, ref] as const;
}

/** SVG / PNG of the current level, CSV tables of the whole design */
function ExportMenu() {
  const [open, setOpen, ref] = usePopover();
  const [visible, setVisible] = useState(false);
  const run = (f: () => unknown) => {
    setOpen(false);
    void f();
  };
  const csv = (kind: CsvKind, label: string) => (
    <button role="menuitem" onClick={() => run(() => exportCsv(kind))}>
      {label}
    </button>
  );
  return (
    <div className="menu-wrap" ref={ref}>
      <button className={open ? 'on' : undefined} aria-expanded={open} onClick={() => setOpen(!open)} title={t('export.title')}>
        {t('export.button')} ▾
      </button>
      {open && (
        <div className="menu export-menu" role="menu">
          <div className="menu-head">{t('export.images')}</div>
          <button role="menuitem" onClick={() => run(() => exportImage('svg', visible))}>
            {t('export.svg')}
          </button>
          <button role="menuitem" onClick={() => run(() => exportImage('png', visible))}>
            {t('export.png')}
          </button>
          <label className="check">
            <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} /> {t('export.visible')}
          </label>
          <div className="menu-head">{t('export.tables')}</div>
          {csv('hierarchy', t('export.csvHierarchy'))}
          {csv('instances', t('export.csvInstances'))}
          {csv('nets', t('export.csvNets'))}
        </div>
      )}
    </div>
  );
}

/** read picked or dropped files, then load them as a project (with a `.vhdviz.json` found among them) */
export async function loadPicked(list: PickedFile[], name: string): Promise<void> {
  const { loadSources, setMessage, project, importSettings } = useStore.getState();
  const { sources, projectFiles } = await readSelection(list);
  if (!sources.length) {
    // only a project file picked: apply it to the design already shown
    if (projectFiles.length && project) {
      try {
        const warnings = importSettings(projectFiles[0].text);
        setMessage(t('settings.loaded', { file: projectFiles[0].path }) + (warnings.length ? ` (${warnings.join('; ')})` : ''));
      } catch (e) {
        setMessage(`${projectFiles[0].path}: ${(e as Error).message}`);
      }
      return;
    }
    setMessage(t('status.noVhdl'));
    return;
  }
  // a folder is the project (and its storage key); loose files are keyed by their names
  void name;
  const root = sources[0].path.includes('/') ? sources[0].path.split('/')[0] : 'files';
  loadSources(root, sources, projectFiles);
}
