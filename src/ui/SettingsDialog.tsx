/** Settings: layout rules (regex / prefix lists) and the project file (save / load / reset). */
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { useStore } from '../store/store';
import { compilePatterns, prefixRegex } from '../layout/rules';
import { defaultRules, FILE_SUFFIX, type RuleSettings } from '../settings/settings';

type RuleKey = keyof RuleSettings;
const RULES: { key: RuleKey; regex: boolean }[] = [
  { key: 'clockPatterns', regex: true },
  { key: 'resetPatterns', regex: true },
  { key: 'clockSources', regex: true },
  { key: 'interfaces', regex: false },
];

const toText = (l: string[]) => l.join('\n');
const toList = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

/** download a text file (no network: a Blob URL clicked locally) */
export function download(name: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const rules = useStore((s) => s.settings.rules);
  const from = useStore((s) => s.settingsFrom);
  const storageKey = useStore((s) => s.storageKey);
  const { setRules, exportSettings, importSettings, resetSettings, setMessage } = useStore.getState();
  const [draft, setDraft] = useState<Record<RuleKey, string>>(() => ({
    clockPatterns: toText(rules.clockPatterns),
    resetPatterns: toText(rules.resetPatterns),
    clockSources: toText(rules.clockSources),
    interfaces: toText(rules.interfaces),
  }));
  const [note, setNote] = useState<string>();
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    boxRef.current?.querySelector('textarea')?.focus();
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const errors: Partial<Record<RuleKey, string[]>> = {};
  for (const r of RULES) {
    const list = toList(draft[r.key]);
    const errs = r.regex
      ? compilePatterns(list).errors.map((e) => `${e.pattern}: ${e.message}`)
      : list.filter((p) => !/^[a-z0-9_*]+$/i.test(p) || !prefixRegex(p)).map((p) => `${p}: ${t('settings.badPrefix')}`);
    if (errs.length) errors[r.key] = errs;
  }
  const invalid = Object.keys(errors).length > 0;
  const changed = RULES.some((r) => toText(toList(draft[r.key])) !== toText(rules[r.key]));

  const apply = () => {
    if (invalid) return;
    setRules({
      clockPatterns: toList(draft.clockPatterns),
      resetPatterns: toList(draft.resetPatterns),
      clockSources: toList(draft.clockSources),
      interfaces: toList(draft.interfaces),
    });
    setNote(t('settings.applied'));
  };
  const restore = () => {
    const d = defaultRules();
    setDraft({
      clockPatterns: toText(d.clockPatterns),
      resetPatterns: toText(d.resetPatterns),
      clockSources: toText(d.clockSources),
      interfaces: toText(d.interfaces),
    });
  };
  const save = () => {
    const f = exportSettings();
    download(f.name, f.text);
    setNote(t('settings.saved', { file: f.name }));
  };
  const load = async (file?: File) => {
    if (!file) return;
    try {
      const warnings = importSettings(await file.text());
      const r = useStore.getState().settings.rules;
      setDraft({
        clockPatterns: toText(r.clockPatterns),
        resetPatterns: toText(r.resetPatterns),
        clockSources: toText(r.clockSources),
        interfaces: toText(r.interfaces),
      });
      const msg = t('settings.loaded', { file: file.name }) + (warnings.length ? ` — ${warnings.join('; ')}` : '');
      setNote(msg);
      setMessage(msg);
    } catch (e) {
      setNote(`${file.name}: ${(e as Error).message}`);
    }
  };

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal settings" role="dialog" aria-modal="true" aria-label={t('settings.title')} ref={boxRef}>
        <header>
          <h2>{t('settings.title')}</h2>
          <button className="x" onClick={onClose} aria-label={t('block.close')} title={t('block.close')}>
            ×
          </button>
        </header>
        <section>
          <h3>{t('settings.rules')}</h3>
          <p className="hint">{t('settings.rulesHint')}</p>
          <div className="rule-grid">
            {RULES.map((r) => (
              <label key={r.key} className={errors[r.key] ? 'bad' : undefined}>
                <span>{t(`settings.${r.key}`)}</span>
                <textarea
                  spellCheck={false}
                  rows={6}
                  value={draft[r.key]}
                  onChange={(e) => setDraft({ ...draft, [r.key]: e.target.value })}
                  data-rule={r.key}
                />
                <small>{t(`settings.${r.key}Hint`)}</small>
                {errors[r.key]?.map((m) => (
                  <small key={m} className="err">
                    {m}
                  </small>
                ))}
              </label>
            ))}
          </div>
          <div className="actions">
            <button className="primary" disabled={invalid || !changed} onClick={apply}>
              {t('settings.apply')}
            </button>
            <button onClick={restore}>{t('settings.defaults')}</button>
          </div>
        </section>
        <section>
          <h3>{t('settings.project')}</h3>
          <p className="hint">{t('settings.projectHint', { suffix: FILE_SUFFIX })}</p>
          <p className="hint">
            {t(`settings.from.${from}`)}
            {storageKey ? ` · ${t('settings.storageKey', { key: storageKey })}` : ''}
          </p>
          <div className="actions">
            <button onClick={save}>{t('settings.save')}</button>
            <button onClick={() => fileRef.current?.click()}>{t('settings.load')}</button>
            <button
              onClick={() => {
                if (window.confirm(t('settings.resetConfirm'))) {
                  resetSettings();
                  restore();
                  setNote(t('settings.resetDone'));
                }
              }}
            >
              {t('settings.reset')}
            </button>
            <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => void load(e.target.files?.[0]).then(() => (e.target.value = ''))} />
          </div>
        </section>
        {note && <p className="note">{note}</p>}
      </div>
    </div>
  );
}
