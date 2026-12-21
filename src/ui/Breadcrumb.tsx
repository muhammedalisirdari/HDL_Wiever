/** Bar above the diagram: Back / Up and the path from the top to the shown level. */
import { t } from '../i18n';
import { useStore } from '../store/store';
import { breadcrumb, hierarchyIndex } from '../store/navigation';

export function Breadcrumb() {
  const project = useStore((s) => s.project);
  const levelPath = useStore((s) => s.levelPath);
  const history = useStore((s) => s.history);
  const { setLevel, back, up } = useStore.getState();
  if (!project?.result.hierarchy || !levelPath) return <nav className="crumbs" />;
  const ix = hierarchyIndex(project.result.hierarchy);
  const crumbs = breadcrumb(ix, levelPath);
  return (
    <nav className="crumbs" aria-label="hierarchy path">
      <button onClick={back} disabled={!history.length} title={t('crumb.back')} aria-label={t('crumb.back')}>
        ←
      </button>
      <button onClick={up} disabled={!ix.parent.has(levelPath)} title={t('crumb.up')} aria-label={t('crumb.up')}>
        ↑
      </button>
      <ol>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={c.path}>
              {last ? (
                <span className="current" aria-current="page">
                  {c.label}
                </span>
              ) : (
                <button className="link" onClick={() => setLevel(c.path)}>
                  {c.label}
                </button>
              )}
              {i > 0 && <span className="ent"> ({c.entity})</span>}
            </li>
          );
        })}
      </ol>
      <span className="crumb-hint">{t('crumb.hint')}</span>
    </nav>
  );
}
