// Pure checks for a creator handle and an https profile or proof link.
// No network calls. Invalid input becomes null. Safe to import from the client.

const HANDLE_FORBIDDEN = /[\s<>"]/;
const HTTPS_SHAPE = /^https:\/\/[^\s<>"]+$/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

export function sanitizeHandle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let handle = value.trim();
  if (handle.startsWith("@")) handle = handle.slice(1);
  if (!handle) return null;
  if (handle.length > 100) return null;
  if (HANDLE_FORBIDDEN.test(handle)) return null;
  return handle;
}

function isIpLiteral(hostname: string): boolean {
  const bare =
    hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  if (bare.includes(":")) return true;
  return IPV4.test(bare);
}

/** https only. No credentials, localhost, or IP-literal host. */
export function parseHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const hostname = url.hostname.toLowerCase();
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost")) return null;
  if (isIpLiteral(hostname)) return null;
  if (!hostname.includes(".")) return null;
  const serialized = url.toString();
  if (serialized.length > 500 || !HTTPS_SHAPE.test(serialized)) return null;
  return serialized;
}
