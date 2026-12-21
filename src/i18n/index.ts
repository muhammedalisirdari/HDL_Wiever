import { en, type StringKey } from './strings.en';

type Table = Record<StringKey, string>;
const tables: Record<string, Table> = { en };
let current: Table = en;

export function setLanguage(lang: string): void {
  current = tables[lang] ?? en;
}

/** translate a key, filling `{name}` placeholders */
export function t(key: StringKey, params?: Record<string, string | number>): string {
  let s: string = current[key] ?? en[key] ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export type { StringKey };
