/** Collapsible card over the diagram: the generic values this level was elaborated with. */
import { useState } from 'react';
import { t } from '../i18n';
import type { GenericValue } from '../model/types';

export function LevelGenerics({ generics }: { generics: GenericValue[] }) {
  const [open, setOpen] = useState(generics.length <= 8);
  if (!generics.length) return null;
  return (
    <div className={`level-generics${open ? ' open' : ''}`}>
      <button className="head" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? '▾' : '▸'} {t('generics.title', { count: generics.length })}
      </button>
      {open && <GenericList generics={generics} />}
    </div>
  );
}

export function GenericList({ generics }: { generics: GenericValue[] }) {
  return (
    <table className="generics">
      <tbody>
        {generics.map((g) => (
          <tr key={g.name} className={g.isDefault ? 'default' : g.missing ? 'missing' : undefined}>
            <td className="name">{g.name}</td>
            <td className="value">
              {g.missing ? t('generics.missing') : g.text}
              {g.value !== undefined && String(g.value) !== g.text && <span className="eval"> = {String(g.value)}</span>}
            </td>
            <td className="note">{g.isDefault ? t('generics.default') : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
