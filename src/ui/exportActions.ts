/** toolbar export actions: they read the shown diagram from the DOM and the design from the store */
import { t } from '../i18n';
import { useStore } from '../store/store';
import { viewport } from '../render/viewport';
import { designCsv, type CsvKind } from '../export/csv';
import { diagramSvg, svgToPng } from '../export/image';
import { download, downloadBlob, safeName } from '../export/download';

const levelName = (path: string) => safeName(path.replace(/\//g, '.'));

export async function exportImage(kind: 'svg' | 'png', visibleOnly: boolean): Promise<void> {
  const st = useStore.getState();
  const wrap = document.querySelector<HTMLElement>('.diagram-wrap');
  const layout = st.layout;
  if (!wrap || !layout) return;
  try {
    const svg = diagramSvg(wrap, layout, visibleOnly ? viewport.visibleWorld() : undefined);
    const name = `${levelName(layout.path)}${visibleOnly ? '-view' : ''}`;
    if (kind === 'svg') {
      download(`${name}.svg`, svg.text, 'image/svg+xml');
      return;
    }
    const png = await svgToPng(svg, 2);
    downloadBlob(`${name}.png`, png.blob);
    if (png.scale < 1) st.setMessage(t('export.tooBig', { scale: Math.round(png.scale * 100) }));
  } catch (e) {
    st.setMessage(t('export.failed', { error: (e as Error).message }));
  }
}

export function exportCsv(kind: CsvKind): void {
  const { project } = useStore.getState();
  if (!project) return;
  // a byte-order mark lets spreadsheet programs detect UTF-8
  download(`${safeName(project.result.hierarchy?.entity ?? project.name)}-${kind}.csv`, '\ufeff' + designCsv(project.result, kind), 'text/csv;charset=utf-8');
}
