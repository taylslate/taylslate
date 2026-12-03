// Post-lookup country check for live YouTube discovery.
// search.list regionCode only biases ranking. snippet.country is the
// hard keep/drop, and it stays in memory with the live stats cache.

const NAME_TO_ISO: Array<{ re: RegExp; iso: string }> = [
  { re: /^(?:united states|u\.s\.a\.|u\.s\.|usa|us)$/i, iso: "US" },
  { re: /^(?:united kingdom|great britain|britain|u\.k\.|uk|gb|england)$/i, iso: "GB" },
  { re: /^(?:canada|canadian|ca)$/i, iso: "CA" },
  { re: /^(?:australia|australian|aus|au)$/i, iso: "AU" },
  { re: /^(?:new zealand|nz)$/i, iso: "NZ" },
  { re: /^(?:india|in)$/i, iso: "IN" },
  { re: /^(?:germany|deutschland|de)$/i, iso: "DE" },
  { re: /^(?:france|fr)$/i, iso: "FR" },
  { re: /^(?:ireland|ie)$/i, iso: "IE" },
];

/** ISO codes the live filter keeps when the brief names no market. */
export const DEFAULT_LIVE_MARKET = ["US"] as const;

/**
 * Two-letter snippet.country. Anything else (blank, a full country name,
 * a region) is unset, and the caller decides with the English check.
 */
export function explicitCountryCode(country: string | null | undefined): string | null {
  const code = (country ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : null;
}

/** Brief market as ISO codes. Null when the brief does not name one. */
export function youtubeMarketFromBrief(raw: unknown): string[] | null {
  const names = readMarketNames(raw);
  if (names.length === 0) return null;
  const codes: string[] = [];
  for (const name of names) {
    const iso = isoFromMarketName(name);
    if (iso && !codes.includes(iso)) codes.push(iso);
  }
  return codes.length > 0 ? codes : null;
}

export function liveMarketCodes(market?: string | readonly string[] | null): string[] {
  if (market == null) return [...DEFAULT_LIVE_MARKET];
  const raw = typeof market === "string" ? [market] : [...market];
  const codes: string[] = [];
  for (const item of raw) {
    const iso = isoFromMarketName(item);
    if (iso && !codes.includes(iso)) codes.push(iso);
  }
  return codes.length > 0 ? codes : [...DEFAULT_LIVE_MARKET];
}

/**
 * match: snippet.country is one of the brief's markets.
 * other: an explicit code outside that list (GB, AU, NZ, IN, ...).
 * unset: no two-letter country. The English check decides.
 */
export function countryMatchesLiveMarket(
  country: string | null | undefined,
  market?: string | readonly string[] | null
): "match" | "other" | "unset" {
  const code = explicitCountryCode(country);
  if (!code) return "unset";
  return liveMarketCodes(market).includes(code) ? "match" : "other";
}

function isoFromMarketName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  for (const row of NAME_TO_ISO) {
    if (row.re.test(trimmed)) return row.iso;
  }
  // A brief can name a market we do not have an alias for (JP, MX, ...).
  // UK is mapped above, because YouTube's code for that market is GB.
  const direct = explicitCountryCode(trimmed);
  return direct;
}

function readMarketNames(raw: unknown): string[] {
  if (typeof raw === "string") {
    return raw
      .split(/[,/]| and /i)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  }
  return [];
}
