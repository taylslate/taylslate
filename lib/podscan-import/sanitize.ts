// Postgres text and jsonb reject U+0000 (22P05). Lone UTF-16
// surrogates are invalid in jsonb for the same reason. Clean a copy
// of the row at write time. The checkpoint keeps the original text.

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function sanitizeString(input: string): string {
  let dirty = false;
  const out: string[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0) {
      dirty = true;
      continue;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out.push(input[i] + input[i + 1]);
        i += 1;
        continue;
      }
      dirty = true;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      dirty = true;
      continue;
    }
    out.push(input[i]);
  }
  return dirty ? out.join("") : input;
}

export function sanitizeValue(value: unknown): unknown {
  if (typeof value === "string") return sanitizeString(value);
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item));
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    out[sanitizeString(key)] = sanitizeValue(value[key]);
  }
  return out;
}

export function sanitizeRow(row: Record<string, unknown>): Record<string, unknown> {
  return sanitizeValue(row) as Record<string, unknown>;
}
