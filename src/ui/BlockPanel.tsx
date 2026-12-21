/** Details panel for the selected instance or glue block. */
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { useStore } from '../store/store';
import type { BlockNode } from '../model/types';
import { bundleToggleKey } from '../layout/buildElkGraph';
import { BUNDLE_LABEL, groupPorts, prefixRegex } from '../layout/rules';
import { clockDomains } from '../store/domains';
import { entityKey, instanceKey, isColor, PALETTE } from '../settings/settings';
import { GenericList } from './LevelGenerics';

export function BlockPanel({ block }: { block: BlockNode }) {
  const { selectBlock, setLevel, highlightNet, highlightNets, followInto, setBlockColor, toggleBundle } = useStore.getState();
  const levelPath = useStore((s) => s.levelPath)!;
  const settings = useStore((s) => s.settings);
  const project = useStore((s) => s.project);
  const glue = block.kind === 'glue';
  const groups = useMemo(() => groupPorts(block.ports, settings.rules.interfaces.map(prefixRegex)), [block, settings.rules.interfaces]);
  const toggles = settings.bundles[levelPath] ?? [];
  const instColor = settings.colors.instance[instanceKey(levelPath, block.id)];
  const entColor = settings.colors.entity[entityKey(block.entity)];
  const current = instColor ?? entColor;
  const [scope, setScope] = useState<'instance' | 'entity'>(instColor || !entColor ? 'instance' : 'entity');
  const domains = useMemo(
    () => (project ? (clockDomains(project.result).level(levelPath).block.get(block.id) ?? []).map((id) => clockDomains(project.result).all.get(id)!) : []),
    [project, levelPath, block.id],
  );
  const moved = !!settings.positions[levelPath]?.[`b:${block.id}`];
  const ordered = groups.flatMap((g) => g.ports);
  return (
    <div className="block-details">
      <div className="panel-head">
        <h3>{t('block.title')}</h3>
        <button className="x" onClick={() => selectBlock(undefined)} title={t('block.close')} aria-label={t('block.close')}>
          ×
        </button>
      </div>
      <div className="net-name">{block.label || block.entity}</div>
      <dl>
        {glue ? (
          <>
            <dt>{t('block.entity')}</dt>
            <dd>{block.entity === 'process' ? t('block.glue.process') : t('block.glue.assign')}</dd>
          </>
        ) : (
          <>
            <dt>{t('block.entity')}</dt>
            <dd>{block.entity}</dd>
            {block.arch && (
              <>
                <dt>{t('block.arch')}</dt>
                <dd>{block.arch}</dd>
              </>
            )}
          </>
        )}
        {block.loc && (
          <>
            <dt>{t('block.source')}</dt>
            <dd className="loc">
              <button className="link" onClick={() => useStore.getState().openSource(block.loc!)} title={t('ctx.instanceSource')}>
                {block.loc.file}:{block.loc.line}
              </button>
            </dd>
          </>
        )}
        {block.clocks?.length ? (
          <>
            <dt>{t('block.clocks')}</dt>
            <dd>{block.clocks.join(', ')}</dd>
          </>
        ) : null}
      </dl>
      {block.isBlackBox && (
        <p className="warn">
          {useStore.getState().project?.result.design.entities[block.entity.toLowerCase()] ? t('block.stub') : t('block.noChild')}
        </p>
      )}
      {block.childPath && (
        <button className="primary" onClick={() => setLevel(block.childPath!)}>
          {t('block.open')}
        </button>
      )}
      {glue && block.text && <pre className="src">{block.text}</pre>}
      {moved && <p className="dim">{t('block.moved')}</p>}
      {domains.length > 0 && (
        <section>
          <h4>{t('block.domains')}</h4>
          <ul className="ifaces">
            {domains.map((d) => (
              <li key={d.id}>
                <span className="sw" style={{ background: d.color, width: 12, height: 12, borderRadius: 3, display: 'inline-block' }} />
                {d.name}
                {d.level !== levelPath && <span className="kind">{d.level}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!glue && (
        <section>
          <h4>{t('block.color')}</h4>
          <div className="swatches">
            {PALETTE.map((c) => (
              <button
                key={c}
                className={`swatch${current === c ? ' on' : ''}`}
                style={{ background: c }}
                title={c}
                aria-label={c}
                onClick={() => setBlockColor(block.id, scope, c)}
              />
            ))}
            <input
              type="color"
              title={t('block.colorCustom')}
              aria-label={t('block.colorCustom')}
              value={isColor(current) ? current : '#ffffff'}
              onChange={(e) => setBlockColor(block.id, scope, e.target.value.toLowerCase())}
            />
            <button disabled={!current} onClick={() => setBlockColor(block.id, scope, undefined)}>
              {t('block.colorClear')}
            </button>
          </div>
          <div className="color-scope">
            <label>
              <input
                type="radio"
                name="color-scope"
                checked={scope === 'instance'}
                onChange={() => {
                  setScope('instance');
                  if (current) setBlockColor(block.id, 'instance', current);
                }}
              />
              {t('block.colorInstance')}
            </label>
            <label>
              <input
                type="radio"
                name="color-scope"
                checked={scope === 'entity'}
                onChange={() => {
                  setScope('entity');
                  if (current) {
                    setBlockColor(block.id, 'instance', undefined);
                    setBlockColor(block.id, 'entity', current);
                  }
                }}
              />
              {t('block.colorEntity', { entity: block.entity })}
            </label>
          </div>
          {settings.view.colorMode === 'domains' && <p className="dim">{t('block.colorDomains')}</p>}
        </section>
      )}
      {groups.some((g) => g.kind === 'bundle' || g.kind === 'prefix') && (
        <section>
          <h4>{t('block.interfaces')}</h4>
          <ul className="ifaces">
            {groups
              .filter((g) => g.kind === 'bundle' || g.kind === 'prefix')
              .map((g) => {
                const collapsed = g.kind === 'bundle' && settings.view.bundles !== toggles.includes(bundleToggleKey(block.id, g.key));
                const nets = [...new Set(g.ports.flatMap((p) => p.nets))];
                return (
                  <li key={g.key}>
                    <button className="link" disabled={!nets.length} onClick={() => highlightNets(nets, false)}>
                      {g.name}
                    </button>
                    <span className="kind">
                      {g.bundle ? t('block.bundleTitle', { kind: BUNDLE_LABEL[g.bundle], count: g.ports.length }) : g.ports.length}
                    </span>
                    {g.kind === 'bundle' && (
                      <button onClick={() => toggleBundle(block.id, g.key)}>{collapsed ? t('block.expand') : t('block.collapse')}</button>
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      )}
      {block.generics.length > 0 && (
        <section>
          <h4>{t('block.generics')}</h4>
          <GenericList generics={block.generics} />
        </section>
      )}
      <section>
        <h4>{t('block.ports', { count: block.ports.length })}</h4>
        <ul className="conns ports">
          {ordered.map((p) => (
            <li key={p.name}>
              <button className="link" disabled={!p.nets.length} onClick={() => p.nets[0] && highlightNet(p.nets[0], false)}>
                <span className="who">{p.name}</span>
                <span className="kind">{p.dir}</span>
                <span className="expr">{p.tie ? p.tie.text || p.tie.kind : p.actuals.join(', ')}</span>
              </button>
              {block.childPath && (
                <button className="follow" title={t('net.followIntoTitle', { block: block.label, port: p.name })} onClick={() => followInto(block.id, p.name)}>
                  ↘
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
