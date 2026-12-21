/** Details panel for the selected instance or glue block. */
import { t } from '../i18n';
import { useStore } from '../store/store';
import type { BlockNode } from '../model/types';
import { GenericList } from './LevelGenerics';

export function BlockPanel({ block }: { block: BlockNode }) {
  const { selectBlock, setLevel, highlightNet, followInto } = useStore.getState();
  const glue = block.kind === 'glue';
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
              {block.loc.file}:{block.loc.line}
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
      {block.isBlackBox && <p className="warn">{t('block.noChild')}</p>}
      {block.childPath && (
        <button className="primary" onClick={() => setLevel(block.childPath!)}>
          {t('block.open')}
        </button>
      )}
      {glue && block.text && <pre className="src">{block.text}</pre>}
      {block.generics.length > 0 && (
        <section>
          <h4>{t('block.generics')}</h4>
          <GenericList generics={block.generics} />
        </section>
      )}
      <section>
        <h4>{t('block.ports', { count: block.ports.length })}</h4>
        <ul className="conns ports">
          {block.ports.map((p) => (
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
