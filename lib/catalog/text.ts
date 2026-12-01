// Strip U+0000 and lone surrogates from text before it is stored.
// Postgres rejects NUL. A lone surrogate breaks JSON.

export function sanitizeText(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0) continue;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += value[i] + value[i + 1];
        i += 1;
        continue;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    out += value[i];
  }
  return out;
}

export function cleanText(value: string, max: number): string {
  const collapsed = sanitizeText(value).replace(/\s+/g, " ").trim();
  return collapsed.slice(0, max).trim();
}

export function normalizeEmail(value: string | null | undefined): string | null {
  if (value == null) return null;
  const text = sanitizeText(value).trim().toLowerCase();
  if (text.length === 0 || text.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return null;
  return text;
}
