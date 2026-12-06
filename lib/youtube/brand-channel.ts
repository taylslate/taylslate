// Product-brand / competitor storefront check for live YouTube discovery.
//
// A channel is a likely brand when one of these holds:
//
// 1. Searching brand. The brief named a brand or a domain, the channel
//    title is that name (or that name plus Official, Store, or Shop), and
//    the title and description have no creator-media signal. A review,
//    podcast, or "I tried" title is kept. A bare link to the brand domain
//    is not enough on its own.
// 2. Storefront copy, and no creator-media signal. One strong phrase is
//    enough: official website, our product(s), buy now, free shipping,
//    use code, customer service, order now, shop now, add to cart, shop all,
//    shop our, our store, our collection, official store. Phrases match on
//    word boundaries, so "unofficial website" and "buy nowadays" do not.
// 3. Company voice plus a commercial token, and no creator-media signal.
//    Voice is "we offer/design/make/build/manufacture/sell", "our mission",
//    or "when you buy". The token is product(s), customer service, warranty,
//    shipping, shop, store, or collection. This is the Sun Home / BlueCube
//    shape: a product company talking about what it sells, without a host.
// 4. Title suffix. The title ends with Inc, LLC, Official, Store, Shop, or
//    Co, on a word boundary, ignoring a trailing period. This still flags
//    when the description has a creator signal. "Costco", "Shop Talk", and
//    "Official Gear" do not, because the marker is not the last word.
//
// Creator-media signals, on the title or the description, block rules 1–3:
// I, I'm, I am, my, me, host, creator, podcast, episode, youtuber, vlog,
// review, unboxing, reaction, commentary, compared, comparison, versus, vs,
// merch, favorite(s), "I tried", "we tried". "shop my favorites" and
// "merch store" stay. A channel that only links the brand's domain stays.

export interface BrandChannelInput {
  title?: string | null;
  description?: string | null;
  customUrl?: string | null;
  brandName?: string | null;
  brandDomain?: string | null;
}

export interface BrandChannelVerdict {
  brand: boolean;
  /** Short label for the discovery log. Null when the channel is kept. */
  reason: string | null;
}

const STRONG_PHRASES: Array<{ label: string; re: RegExp }> = [
  { label: "official website", re: /\bofficial\s+website\b/i },
  { label: "our products", re: /\bour\s+products?\b/i },
  { label: "buy now", re: /\bbuy\s+now\b/i },
  { label: "free shipping", re: /\bfree\s+shipping\b/i },
  { label: "use code", re: /\buse\s+code\b/i },
  { label: "customer service", re: /\bcustomer\s+service\b/i },
  { label: "order now", re: /\border\s+now\b/i },
  { label: "shop now", re: /\bshop\s+now\b/i },
  { label: "add to cart", re: /\badd\s+to\s+cart\b/i },
  { label: "shop all", re: /\bshop\s+all\b/i },
  { label: "shop our", re: /\bshop\s+our\b/i },
  { label: "our store", re: /\bour\s+store\b/i },
  { label: "our collection", re: /\bour\s+collection\b/i },
  { label: "official store", re: /\bofficial\s+store\b/i },
];

const COMPANY_VOICE =
  /\b(?:we\s+(?:offer|design|make|build|manufacture|sell)|our\s+mission|when\s+you\s+buy)\b/i;

const COMMERCIAL_TOKEN =
  /\b(?:products?|customer\s+service|warrant(?:y|ies)|shipping|shop|store|collection)\b/i;

const CREATOR_SIGNAL =
  /\b(?:i am|i'm|i’m|i|my|me|host|creator|podcast|episode|youtuber|vlogs?|vlogger|reviews?|reviewed|reviewing|unboxing|reaction|commentary|compared|comparison|versus|vs|merch|favorites?|tried)\b/i;

const TITLE_MARKER_LABELS: Record<string, string> = {
  inc: "Inc",
  llc: "LLC",
  official: "Official",
  store: "Store",
  shop: "Shop",
  co: "Co",
};

const TITLE_SUFFIXES = new Set(["official", "store", "shop"]);

export function isLikelyBrandChannel(input: BrandChannelInput): BrandChannelVerdict {
  const title = input.title ?? "";
  const description = input.description ?? "";
  const text = `${title}\n${description}`;
  const creator = CREATOR_SIGNAL.test(text);
  const marker = titleCompanyMarker(title);

  if (!creator) {
    const own = searchingBrandReason(input, title, description);
    if (own) return { brand: true, reason: own };
    for (const phrase of STRONG_PHRASES) {
      if (phrase.re.test(text)) return { brand: true, reason: phrase.label };
    }
    if (COMPANY_VOICE.test(description) && COMMERCIAL_TOKEN.test(description)) {
      return { brand: true, reason: "storefront" };
    }
  }

  if (marker) return { brand: true, reason: marker };
  return { brand: false, reason: null };
}

function searchingBrandReason(input: BrandChannelInput, title: string, description: string): string | null {
  const brandName = (input.brandName ?? "").trim();
  if (brandName && titleIsBrand(title, brandName)) return "searching brand";
  const host = domainHost(input.brandDomain);
  if (!host) return null;
  if (!textHasHost(`${description} ${input.customUrl ?? ""}`, host)) return null;
  if (STRONG_PHRASES.some((phrase) => phrase.re.test(`${title}\n${description}`))) return "searching brand";
  return null;
}

function textHasHost(text: string, host: string): boolean {
  const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[^a-z0-9])${escaped}(?![a-z0-9])(?!\\.[a-z])`, "i");
  return re.test(text);
}

function titleIsBrand(title: string, brandName: string): boolean {
  const left = normalizeName(title);
  const right = normalizeName(brandName);
  if (left.length < 3 || right.length < 3) return false;
  if (left === right) return true;
  for (const suffix of TITLE_SUFFIXES) {
    if (left === `${right} ${suffix}`) return true;
  }
  return false;
}

function titleCompanyMarker(title: string): string | null {
  const trimmed = title.trim().replace(/[\s.]+$/g, "");
  const match = trimmed.match(/\b(inc|llc|official|store|shop|co)$/i);
  if (!match) return null;
  return TITLE_MARKER_LABELS[match[1].toLowerCase()] ?? match[1];
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function domainHost(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const host = new URL(withScheme).hostname.toLowerCase().replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}
