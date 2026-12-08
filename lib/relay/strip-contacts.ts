// Strip emails, phone numbers, social profiles, handles, and contact
// links from text one side writes to the other. Locked until the IO
// is signed. Plain text, HTML, and the subject all go through here.
// No I/O.

const MAX_INPUT = 20000;
const REMOVED = "[contact removed]";

const MAILTO = /(?:mailto:|tel:|sms:)[^\s<>"']+/gi;

const CONTACT_HOST =
  /(?:https?:\/\/)?(?:www\.)?(?:wa\.me|api\.whatsapp\.com|t\.me|telegram\.me|signal\.me|calendly\.com|cal\.com|linktr\.ee)(?:\/[^\s<>"']*)?/gi;

const LINKEDIN =
  /(?:https?:\/\/)?(?:[a-z0-9-]{1,63}\.){0,3}linkedin\.com\/in\/[^\s<>"']*/gi;

const URL = /https?:\/\/[^\s<>"']+/gi;

const EMAIL =
  /[a-z0-9](?:[a-z0-9._%+-]{0,62})?(?:\s*@\s*|\s*(?:\[at\]|\(at\)|\bat\b)\s*)[a-z0-9](?:[a-z0-9.-]{0,251})?(?:\s*(?:\.|\[dot\]|\(dot\)|\bdot\b)\s*[a-z0-9](?:[a-z0-9-]{0,62})?)+/gi;

// Bare @handle. Dots are internal only, so a sentence period stays.
const HANDLE = /@[A-Za-z0-9_](?:[A-Za-z0-9_]|[.][A-Za-z0-9_]){1,63}/g;

// @3pm, @10am, @10:30, @10:30pm, a 1-2 digit hour (@10), @noon, and @midnight.
// A trailing period is sentence punctuation, not part of the hour.
// A space after @ never reaches this check.
const CLOCK =
  /^@(?:\d{1,2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?|noon|midnight)(?![A-Za-z0-9_])/i;

// @100k, @2x, and the same shape with K, M, or X. Not @2xx.
const MULTIPLIER = /^\d+[kKmMxX]$/;

const DATE = /\b\d{4}-\d{2}-\d{2}\b/g;
const MONEY = /\$\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\$\d+(?:\.\d{1,2})?/g;

// Profile hosts removed while a thread is locked. Add a host here.
// Up to three labels may sit in front (www, m, mobile, vm, web).
// youtube.com counts only for /@handle, /c/, /channel/, and /user/.
// substack.com counts for a newsletter subdomain, not the bare site.
// linkedin.com counts for any path, including country subdomains.
export const SOCIAL_PROFILE_HOSTS = [
  "instagram.com",
  "instagr.am",
  "x.com",
  "twitter.com",
  "tiktok.com",
  "youtube.com",
  "youtu.be",
  "facebook.com",
  "fb.com",
  "fb.me",
  "threads.net",
  "threads.com",
  "snapchat.com",
  "pinterest.com",
  "twitch.tv",
  "bsky.app",
  "linkedin.com",
  "linktr.ee",
  "beacons.ai",
  "substack.com",
  "patreon.com",
  "onlyfans.com",
] as const;

const SOCIAL_URL = buildSocialUrlPattern(SOCIAL_PROFILE_HOSTS);

export const CONTACT_STRIP_PATTERNS = [
  { name: "mailto", source: MAILTO.source },
  { name: "contact_host", source: CONTACT_HOST.source },
  { name: "linkedin", source: LINKEDIN.source },
  { name: "social", source: SOCIAL_URL.source },
  { name: "url", source: URL.source },
  { name: "email", source: EMAIL.source },
  { name: "handle", source: HANDLE.source },
] as const;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildSocialUrlPattern(hosts: readonly string[]): RegExp {
  const labels = "(?:[a-z0-9-]{1,63}\\.){0,3}";
  const prefix = `(?:https?://)?${labels}`;
  const general: string[] = [];
  const parts: string[] = [];
  for (const host of hosts) {
    const escaped = escapeRegExp(host);
    if (host === "youtube.com") {
      parts.push(
        `${prefix}${escaped}/(?:@[^\\s<>"'/]+|c/[^\\s<>"']*|channel/[^\\s<>"']*|user/[^\\s<>"']*)`
      );
    } else if (host === "substack.com") {
      parts.push(
        `${prefix}(?!www\\.)[a-z0-9-]{1,63}\\.${escaped}(?![A-Za-z0-9.-])(?:/[^\\s<>"']*)?`
      );
    } else if (host === "linkedin.com") {
      parts.push(`${prefix}${escaped}/[^\\s<>"']+`);
    } else {
      general.push(escaped);
    }
  }
  if (general.length > 0) {
    parts.unshift(`${prefix}(?:${general.join("|")})/[^\\s<>"']+`);
  }
  return new RegExp(parts.join("|"), "gi");
}

function replaceAll(input: string, pattern: RegExp, value: string): string {
  pattern.lastIndex = 0;
  return input.replace(pattern, value);
}

function hostBoundary(input: string, index: number): boolean {
  if (index <= 0) return true;
  const prev = input[index - 1];
  return /[\s<>"'(\[{,;:|=]/.test(prev);
}

function replaceHosts(input: string): string {
  CONTACT_HOST.lastIndex = 0;
  return input.replace(CONTACT_HOST, (match, offset: number) => {
    if (!hostBoundary(input, offset)) return match;
    return REMOVED;
  });
}

function replaceSocialUrls(input: string): string {
  SOCIAL_URL.lastIndex = 0;
  return input.replace(SOCIAL_URL, (match, offset: number) => {
    if (!hostBoundary(input, offset)) return match;
    return REMOVED;
  });
}

function urlHasContact(url: string): boolean {
  const cut = url.indexOf("://");
  const rest = cut >= 0 ? url.slice(cut + 3) : url;
  const pathAt = rest.indexOf("/");
  const queryAt = rest.indexOf("?");
  const start = pathAt >= 0 ? pathAt : queryAt;
  if (start < 0) return false;
  const hay = rest.slice(start);
  if (hay.includes("@")) return true;
  return /\b(?:\[at\]|\(at\)|\bat\b)\b/i.test(hay);
}

function replaceContactUrls(input: string): string {
  URL.lastIndex = 0;
  return input.replace(URL, (match) => (urlHasContact(match) ? REMOVED : match));
}

function isEmailLocalPrefix(input: string, atIndex: number): boolean {
  let index = atIndex - 1;
  if (index < 0 || !/[A-Za-z0-9._%+-]/.test(input[index])) return false;
  let sawBody = false;
  while (index >= 0 && /[A-Za-z0-9._%+-]/.test(input[index])) {
    if (/[A-Za-z0-9]/.test(input[index])) sawBody = true;
    index -= 1;
  }
  return sawBody;
}

function hasUnicodeTail(input: string, end: number): boolean {
  if (end >= input.length) return false;
  const next = input[end];
  return next.charCodeAt(0) > 127 && /[\p{L}\p{N}]/u.test(next);
}

function replaceHandles(input: string): string {
  if (!input.includes("@")) return input;
  HANDLE.lastIndex = 0;
  return input.replace(HANDLE, (match, offset: number) => {
    if (isEmailLocalPrefix(input, offset)) return match;
    if (hasUnicodeTail(input, offset + match.length)) return match;
    if (CLOCK.test(input.slice(offset))) return match;
    if (MULTIPLIER.test(match.slice(1))) return match;
    return REMOVED;
  });
}

function stripPhones(input: string): string {
  let out = "";
  let i = 0;
  while (i < input.length) {
    const startChar = input[i];
    if (startChar === "+" || startChar === "(" || isDigit(startChar)) {
      let j = i;
      if (input[j] === "+") j += 1;
      let digits = 0;
      let seps = 0;
      while (j < input.length) {
        const char = input[j];
        if (isDigit(char)) {
          digits += 1;
          j += 1;
          continue;
        }
        if (char === " " || char === "." || char === "-" || char === "(" || char === ")") {
          seps += 1;
          j += 1;
          continue;
        }
        break;
      }
      const scanEnd = j;
      while (j > i && isPhoneSep(input[j - 1])) {
        j -= 1;
        seps -= 1;
      }
      const spanned = input.slice(i, j);
      if (digits >= 7 && (seps > 0 || startChar === "+") && !isDateLike(spanned)) {
        out += REMOVED;
        i = j;
        continue;
      }
      // A shorter slice of a run that did not qualify cannot qualify.
      out += input.slice(i, scanEnd);
      i = scanEnd;
      continue;
    }
    out += input[i];
    i += 1;
  }
  return out;
}

function isDigit(char: string): boolean {
  return char >= "0" && char <= "9";
}

function isPhoneSep(char: string): boolean {
  return char === " " || char === "." || char === "-" || char === "(" || char === ")";
}

function isDateLike(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function protect(input: string): { text: string; tokens: string[] } {
  const tokens: string[] = [];
  const stash = (match: string) => {
    const token = `\u0001${tokens.length}\u0001`;
    tokens.push(match);
    return token;
  };
  DATE.lastIndex = 0;
  MONEY.lastIndex = 0;
  const dated = input.replace(DATE, stash);
  const text = dated.replace(MONEY, stash);
  return { text, tokens };
}

function restore(input: string, tokens: string[]): string {
  return input.replace(/\u0001(\d+)\u0001/g, (_match, index: string) => tokens[Number(index)] ?? "");
}

export function stripContactDetails(
  text: string,
  opts: { unlocked: boolean }
): { text: string; removed: boolean } {
  if (opts.unlocked) return { text, removed: false };
  const capped = text.length > MAX_INPUT ? text.slice(0, MAX_INPUT) : text;
  const saved = protect(capped);
  let next = saved.text;
  next = replaceAll(next, MAILTO, REMOVED);
  next = replaceHosts(next);
  next = replaceAll(next, LINKEDIN, REMOVED);
  next = replaceSocialUrls(next);
  next = replaceContactUrls(next);
  if (/@|\[at\]|\(at\)|\bat\b/i.test(next)) next = replaceAll(next, EMAIL, REMOVED);
  next = replaceHandles(next);
  next = stripPhones(next);
  next = restore(next, saved.tokens);
  return { text: next, removed: next !== capped };
}
