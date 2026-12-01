import { isIP } from "node:net";
import { sanitizeText } from "./text";

export type LookupFn = (host: string) => Promise<string[]>;

export type HostSkip = "protocol" | "loopback" | "private" | "dns";

export function cleanHttpUrl(value: string | null | undefined): string | null {
  if (value == null) return null;
  const text = sanitizeText(value).trim();
  if (!text || text.length > 2000 || text.includes("@")) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.toString();
}

export function isBlockedIp(ip: string): boolean {
  const raw = ip.trim().toLowerCase();
  const mapped = raw.startsWith("::ffff:") ? raw.slice(7) : raw;
  if (isIP(mapped) === 4) return blockedV4(mapped);
  if (isIP(raw) === 6) return blockedV6(raw);
  return true;
}

function blockedV4(ip: string): boolean {
  const parts = ip.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function blockedV6(ip: string): boolean {
  const value = ip.toLowerCase();
  if (value === "::1" || value === "::") return true;
  if (value.startsWith("fe8") || value.startsWith("fe9") || value.startsWith("fea") || value.startsWith("feb")) {
    return true;
  }
  if (value.startsWith("fc") || value.startsWith("fd")) return true;
  const head = value.split(":")[0] ?? "";
  if (/^ff[0-9a-f]{2}$/.test(head)) return true;
  return false;
}

export function hostSkip(host: string): HostSkip | null {
  const name = host.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (!name || name === "localhost" || name.endsWith(".localhost")) return "loopback";
  if (isIP(name)) return isBlockedIp(name) ? skipForAddress(name) : null;
  return null;
}

function skipForAddress(address: string): HostSkip {
  const value = address.trim().toLowerCase();
  if (value === "::1" || value.startsWith("127.")) return "loopback";
  return "private";
}

export async function assertPublicHost(host: string, lookup: LookupFn): Promise<HostSkip | null> {
  const local = hostSkip(host);
  if (local) return local;
  const name = host.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (isIP(name)) return null;
  let addresses: string[];
  try {
    addresses = await lookup(name);
  } catch {
    return "dns";
  }
  if (addresses.length === 0) return "dns";
  for (const address of addresses) {
    if (isBlockedIp(address)) return skipForAddress(address);
  }
  return null;
}
