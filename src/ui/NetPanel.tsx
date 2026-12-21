import { t } from '../i18n';
import { currentLevel, useStore } from '../store/store';
import type { Connection, LevelView, Net } from '../model/types';
import { viewport } from '../render/viewport';
import { portRect } from '../render/Diagram';
import { hierarchyIndex } from '../store/navigation';

function endpointName(level: LevelView, c: Connection): { who: string; kind?: string } {
  if (c.block === '@boundary') return { who: c.port, kind: t('net.boundary') };
  const b = level.blocks.find((x) => x.id === c.block);
  if (!b) return { who: c.block };
  if (b.kind === 'glue') return { who: b.label || b.text || b.entity, kind: t('level.glue') };
  return { who: `${b.label}.${c.port}` };
}

function ConnList({ title, list, level, net }: { title: string; list: Connection[]; level: LevelView; net: Net }) {
  const layout = useStore((s) => s.layout);
  const project = useStore((s) => s.project);
  const { focusNet, followInto, followUp } = useStore.getState();
  if (!list.length) return null;
  const ix = hierarchyIndex(project?.result.hierarchy);
  const parent = ix.parent.get(level.path);
  const parentNode = parent ? ix.nodes.get(parent) : undefined;
  const parentLabel = parentNode ? (ix.parent.has(parentNode.path) ? parentNode.instLabel : parentNode.entity) : undefined;
  return (
    <section>
      <h4>{title}</h4>
      <ul className="conns">
        {list.map((c, i) => {
          const { who, kind } = endpointName(level, c);
          const child = c.block === '@boundary' ? undefined : level.blocks.find((b) => b.id === c.block && b.childPath);
          return (
            <li key={i}>
              <button
                className="link"
                onClick={() => {
                  focusNet(net.id);
                  const r = layout && portRect(layout, c.block, c.port);
                  if (r) viewport.focus(r, 1.2);
                }}
              >
                <span className="who">{who}</span>
                {kind && <span className="kind">{kind}</span>}
                {c.expr && c.expr !== net.name && <span className="expr">{c.expr}</span>}
              </button>
              {child && (
                <button
                  className="follow"
                  title={t('net.followIntoTitle', { block: child.label, port: c.port })}
                  onClick={() => followInto(child.id, c.port)}
                >
                  ↘ {t('net.followInto', { block: child.label })}
                </button>
              )}
              {c.block === '@boundary' && parentLabel && (
                <button className="follow" title={t('net.followUpTitle', { port: c.port })} onClick={() => followUp(c.port)}>
                  ↗ {t('net.followUp', { block: parentLabel })}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function NetPanel() {
  const highlights = useStore((s) => s.highlights);
  const level = useStore(currentLevel);
  const { removeHighlight, clearHighlights, focusNet } = useStore.getState();
  if (!level) return null;
  const nets = new Map(level.nets.map((n) => [n.id, n]));
  const active = highlights.length ? nets.get(highlights[highlights.length - 1].net) : undefined;
  return (
    <>
      <h3>{t('net.title')}</h3>
      {!active && <p className="hint">{t('net.none')}</p>}
      {highlights.length > 1 && (
        <section>
          <h4>{t('net.highlighted')}</h4>
          <div className="chips">
            {highlights.map((h) => (
              <span key={h.net} className="chip" style={{ borderColor: h.color }}>
                <button className="link" style={{ color: h.color }} onClick={() => focusNet(h.net)}>
                  {nets.get(h.net)?.name ?? h.net}
                </button>
                <button className="x" title={t('net.remove')} onClick={() => removeHighlight(h.net)}>
                  ×
                </button>
              </span>
            ))}
          </div>
        </section>
      )}
      {active && <NetDetails net={active} level={level} color={highlights[highlights.length - 1].color} />}
      {highlights.length > 0 && (
        <button className="clear" onClick={clearHighlights}>
          {t('net.clear')}
        </button>
      )}
    </>
  );
}

function NetDetails({ net, level, color }: { net: Net; level: LevelView; color: string }) {
  const drivers = net.connections.filter((c) => c.role === 'driver');
  const loads = net.connections.filter((c) => c.role === 'load');
  const bidir = net.connections.filter((c) => c.role === 'bidir');
  return (
    <div className="net-details">
      <div className="net-name" style={{ color }}>
        {net.name}
      </div>
      <div className="tags">
        <span className="tag">{t(`net.kind.${net.kind}` as 'net.kind.port')}</span>
        {net.isClock && <span className="tag clock">{t('net.clock')}</span>}
        {net.isReset && <span className="tag reset">{t('net.reset')}</span>}
      </div>
      <dl>
        <dt>{t('net.type')}</dt>
        <dd>{net.type || '—'}</dd>
        {net.widthLabel && (
          <>
            <dt>{t('net.width')}</dt>
            <dd>
              {net.widthLabel}
              {net.width ? ` (${net.width})` : ''}
            </dd>
          </>
        )}
      </dl>
      {net.comment && <p className="comment">-- {net.comment}</p>}
      <ConnList title={t('net.drivers', { count: drivers.length })} list={drivers} level={level} net={net} />
      {!drivers.length && !bidir.length && <p className="warn">{t('net.noDriver')}</p>}
      <ConnList title={t('net.loads', { count: loads.length })} list={loads} level={level} net={net} />
      <ConnList title={t('net.bidir', { count: bidir.length })} list={bidir} level={level} net={net} />
      {net.loc && (
        <p className="loc">
          <button className="link" onClick={() => useStore.getState().openSource(net.loc!)} title={t('ctx.netSource')}>
            {t('net.declared', { loc: `${net.loc.file}:${net.loc.line}` })}
          </button>
        </p>
      )}
    </div>
  );
}
