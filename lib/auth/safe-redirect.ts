// Client-safe same-origin redirect check. No server-only imports, no Node APIs.
//
// Accept only a relative path. Reject scheme URLs, protocol-relative values,
// backslash tricks, control characters, and encoded forms of those. Resolve
// the path, then run the same checks on the resolved path. That second pass
// is what rejects a dot-segment input whose parsed pathname is protocol-relative.

const HARD_FALLBACK = "/dashboard";
const INTERNAL_BASE = "https://safe-redirect.invalid";

// C0/C1 controls, backslash, Unicode spaces, and invisible format characters.
const FORBIDDEN =
  /[\u0000-\u001F\u007F-\u009F\\\u00A0\u061C\u1680\u180E\u2000-\u200F\u2028-\u202E\u202F\u205F\u2060-\u206F\u3000\uFEFF]/;

function hasSingleLeadingSlash(value: string): boolean {
  return value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\");
}

// Rules 2 and 3. Used on the raw value and on each percent-decoded form.
function passesPathShape(value: string): boolean {
  if (FORBIDDEN.test(value)) return false;
  if (!hasSingleLeadingSlash(value)) return false;
  return true;
}

// Rule 1, then rules 2 and 3. Reject leading or trailing whitespace instead of trimming it away.
function passesInputShape(value: string): boolean {
  if (value.length === 0 || value.trim() !== value) return false;
  return passesPathShape(value);
}

// Rule 4. Decode up to three times. Stop when a decode throws or changes nothing.
// A decoded form that fails rules 2 or 3 rejects the whole value.
function passesDecodedForms(value: string): boolean {
  let current = value;
  for (let i = 0; i < 3; i++) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      return true;
    }
    if (decoded === current) return true;
    if (!passesPathShape(decoded)) return false;
    current = decoded;
  }
  return true;
}

function resolveBase(origin?: string): URL {
  if (typeof origin === "string" && origin.length > 0) {
    try {
      const parsed = new URL(origin);
      if (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        parsed.origin !== "null"
      ) {
        return new URL(parsed.origin);
      }
    } catch {
      // Fall through to the fixed internal base.
    }
  }
  return new URL(INTERNAL_BASE);
}

function candidate(raw: string, base: URL): string | null {
  if (!passesInputShape(raw) || !passesDecodedForms(raw)) return null;

  let resolved: URL;
  try {
    resolved = new URL(raw, base);
  } catch {
    return null;
  }
  if (resolved.origin !== base.origin) return null;

  const output = `${resolved.pathname}${resolved.search}${resolved.hash}`;
  if (!passesInputShape(output) || !passesDecodedForms(output)) return null;

  let again: URL;
  try {
    again = new URL(output, base);
  } catch {
    return null;
  }
  if (again.origin !== base.origin) return null;
  const stable = `${again.pathname}${again.search}${again.hash}`;
  if (stable !== output) return null;
  return output;
}

function safeFallback(fallback: string, base: URL): string {
  return candidate(fallback, base) === fallback ? fallback : HARD_FALLBACK;
}

export function safeRedirectPath(raw: unknown, fallback: string, origin?: string): string {
  const base = resolveBase(origin);
  const fallbackPath = safeFallback(fallback, base);
  if (typeof raw !== "string") return fallbackPath;
  return candidate(raw, base) ?? fallbackPath;
}

export function safeRedirectPathOrNull(raw: unknown, origin?: string): string | null {
  if (typeof raw !== "string") return null;
  return candidate(raw, resolveBase(origin));
}
