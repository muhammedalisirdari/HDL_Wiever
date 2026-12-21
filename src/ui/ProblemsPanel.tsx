import { useMemo, useState } from 'react';
import { t, type StringKey } from '../i18n';
import { useStore } from '../store/store';
import { collectProblems, problemCounts, type Problem, type ProblemCategory } from '../store/problems';
import type { Severity } from '../model/types';

const MAX_ROWS = 500;
const CATEGORIES: (ProblemCategory | 'all')[] = ['all', 'connectivity', 'binding', 'parse', 'cdc'];
const SEVERITIES: { sev: Severity; key: StringKey }[] = [
  { sev: 'error', key: 'problems.errors' },
  { sev: 'warning', key: 'problems.warnings' },
  { sev: 'info', key: 'problems.infos' },
];

export function ProblemsPanel() {
  const project = useStore((s) => s.project);
  const levelPath = useStore((s) => s.levelPath);
  const { setShowProblems, reveal, openSource } = useStore.getState();
  const problems = useMemo(() => (project ? collectProblems(project.result) : []), [project]);
  const counts = useMemo(() => problemCounts(problems), [problems]);
  const [sevs, setSevs] = useState<Record<Severity, boolean>>({ error: true, warning: true, info: true });
  const [cat, setCat] = useState<ProblemCategory | 'all'>('all');
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<number>();

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return problems.filter(
      (p) =>
        sevs[p.severity] &&
        (cat === 'all' || p.category === cat) &&
        (!q || p.message.toLowerCase().includes(q) || p.code.includes(q) || (p.loc?.file.toLowerCase().includes(q) ?? false)),
    );
  }, [problems, sevs, cat, query]);

  const show = (p: Problem) => {
    setActive(p.id);
    // into the diagram when the problem belongs to a level; to its source line when nothing is drawn for it
    if (p.target) reveal(p.target);
    if (p.loc && (!p.target || p.code === 'unused-signal')) openSource(p.loc);
  };

  return (
    <section className="problems-pane" aria-label={t('problems.title')}>
      <header>
        <strong>{t('problems.title')}</strong>
        {SEVERITIES.map(({ sev, key }) => (
          <label key={sev} className={`sevchip ${sev}${sevs[sev] ? ' on' : ''}`}>
            <input type="checkbox" checked={sevs[sev]} onChange={(e) => setSevs({ ...sevs, [sev]: e.target.checked })} />
            <SevIcon sev={sev} /> {counts[sev]} {t(key)}
          </label>
        ))}
        <select value={cat} onChange={(e) => setCat(e.target.value as ProblemCategory | 'all')}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`problems.cat.${c}` as StringKey)}
            </option>
          ))}
        </select>
        <input className="pfilter" type="search" value={query} placeholder={t('problems.filter')} onChange={(e) => setQuery(e.target.value)} />
        <span className="dim">{t('problems.shown', { shown: shown.length, total: problems.length })}</span>
        <span className="spacer" />
        <button className="close" onClick={() => setShowProblems(false)} title={t('problems.close')} aria-label={t('problems.close')}>
          ×
        </button>
      </header>
      {cat === 'cdc' && <div className="note">{t('problems.cdcNote')}</div>}
      <div className="problems-list" role="list">
        {!shown.length && <div className="note">{t('problems.none')}</div>}
        {shown.slice(0, MAX_ROWS).map((p) => (
          <div
            key={p.id}
            role="listitem"
            className={`prow ${p.severity}${p.id === active ? ' active' : ''}${p.target?.path === levelPath ? ' here' : ''}`}
            onClick={() => show(p)}
            title={p.target ? t('problems.show') : undefined}
          >
            <SevIcon sev={p.severity} />
            <span className="pmsg">{p.message}</span>
            <span className="pcode">{p.code}</span>
            {p.loc && (
              <button
                className="link ploc"
                onClick={(e) => {
                  e.stopPropagation();
                  setActive(p.id);
                  openSource(p.loc!);
                }}
              >
                {p.loc.file}:{p.loc.line}
              </button>
            )}
          </div>
        ))}
        {shown.length > MAX_ROWS && <div className="note">{t('problems.shown', { shown: MAX_ROWS, total: shown.length })}</div>}
      </div>
    </section>
  );
}

export function SevIcon({ sev }: { sev: Severity }) {
  return <span className={`sev ${sev}`} aria-label={sev}>{sev === 'error' ? '⨯' : sev === 'warning' ? '!' : 'i'}</span>;
}
