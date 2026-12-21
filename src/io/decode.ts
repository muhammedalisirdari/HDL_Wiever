/** Decode source bytes: UTF-8 when valid, otherwise Latin-1 (old projects often use ISO-8859-x comments). */
export function decodeSource(bytes: Uint8Array): string {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  } catch {
    return new TextDecoder('latin1').decode(bytes);
  }
}
