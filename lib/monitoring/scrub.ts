const REDACTED = "[Filtered]";

const EMAIL =
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

const JWT =
  /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;

const SECRET_TOKEN =
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]+\b|\bwhsec_[A-Za-z0-9]+\b|\bsb_secret_[A-Za-z0-9_-]+\b|\bre_[A-Za-z0-9_-]{8,}\b/g;

const STRIPE_ID =
  /\b(?:pi|pm|ch|cs|seti|cus|acct|sub|price|prod|po|py|txn|src|card|evt|req|tok)_[A-Za-z0-9]{8,}\b/g;

const BEARER = /\bBearer\s+\S+/gi;

const BASIC_AUTH = /\bAuthorization:\s*Basic\s+\S+/gi;

const ENCODED_EMAIL =
  /\b[A-Z0-9._%+-]+%40[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

const ASSIGNED_SECRET =
  /\b(code_verifier|access_token|refresh_token|token_hash|api_key|apikey|password|secret|token|code|otp)=([^\s&]+)/gi;

// Payment and sign-in paths. Request bodies on these routes are dropped.
const MONEY_OR_AUTH =
  /^\/(?:login|signup|callback|forgot-password|reset-password|auth|oauth)(?:\/|$)|\/api\/(?:auth|oauth|stripe|billing|payouts|invoices|statements)(?:\/|$)|\/api\/webhooks\/(?:stripe|docusign)(?:\/|$)|\/api\/deals\/[^/]+\/(?:charge-episode|setup-intent|send-to-docusign|docusign-return|io\/docusign)(?:\/|$)|\/api\/youtube\/callback(?:\/|$)|\/api\/cron\/(?:payout-releases|monthly-statements)(?:\/|$)|\/api\/admin\/test-login(?:\/|$)/;

const MAX_DEPTH = 20;

function isDict(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/-/g, "_");
  return (
    normalized === "cookie" ||
    normalized === "cookies" ||
    normalized === "set_cookie" ||
    normalized === "authorization" ||
    normalized === "proxy_authorization" ||
    normalized === "x_api_key" ||
    normalized === "api_key" ||
    normalized === "apikey" ||
    normalized === "stripe_signature" ||
    normalized === "password" ||
    normalized === "passwd" ||
    normalized === "secret" ||
    normalized === "token" ||
    normalized === "access_token" ||
    normalized === "refresh_token" ||
    normalized === "id_token" ||
    normalized === "token_hash" ||
    normalized === "email" ||
    normalized === "email_address" ||
    normalized === "query_string" ||
    normalized === "querystring" ||
    normalized === "code" ||
    normalized === "otp" ||
    normalized === "code_verifier" ||
    normalized === "verification_code" ||
    normalized.endsWith("_token") ||
    normalized.endsWith("_secret") ||
    normalized.endsWith("_password")
  );
}

function stripQueryAndHash(value: string): string {
  // A query can sit inside a longer line, as in "GET /callback?code=...".
  // The path or absolute URL is kept. A question mark in ordinary prose has
  // no URL in front of it, so it stays.
  return value.replace(
    /((?:https?:\/\/|\/)[^\s?#"'<>]*)[?#][^\s"'<>]*/gi,
    "$1",
  );
}

function scrubString(value: string): string {
  return stripQueryAndHash(value)
    .replace(BASIC_AUTH, "Authorization: Basic [Filtered]")
    .replace(BEARER, "Bearer [Filtered]")
    .replace(ASSIGNED_SECRET, "$1=[Filtered]")
    .replace(JWT, REDACTED)
    .replace(SECRET_TOKEN, REDACTED)
    .replace(STRIPE_ID, REDACTED)
    .replace(ENCODED_EMAIL, REDACTED)
    .replace(EMAIL, REDACTED);
}

function scrubValue(
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
): unknown {
  if (depth > MAX_DEPTH) return REDACTED;
  if (typeof value === "string") return scrubString(value);
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    value == null
  ) {
    return value;
  }
  if (typeof value !== "object") return REDACTED;
  // Only ancestors count. A second reference to the same object is not a cycle.
  if (seen.has(value)) return REDACTED;
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => scrubValue(item, depth + 1, seen));
    }
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      out[key] = isSensitiveKey(key)
        ? REDACTED
        : scrubValue(child, depth + 1, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

export function requestPath(value: string): string {
  const embedded = value.match(/https?:\/\/[^\s]+/i);
  const candidate = (embedded ? embedded[0] : value).trim();
  try {
    if (/^https?:\/\//i.test(candidate)) {
      return new URL(candidate).pathname;
    }
  } catch {
    // Not a parseable absolute URL. Fall through to the path slice.
  }
  const withoutQuery = candidate.split("?")[0]?.split("#")[0] ?? candidate;
  const pathStart = withoutQuery.indexOf("/");
  return pathStart >= 0 ? withoutQuery.slice(pathStart) : withoutQuery;
}

export function isMoneyOrAuthUrl(value: string): boolean {
  return MONEY_OR_AUTH.test(requestPath(value));
}

function deleteSensitiveHeaders(headers: unknown): void {
  if (!isDict(headers)) return;
  for (const key of Object.keys(headers)) {
    if (isSensitiveKey(key)) delete headers[key];
  }
}

function dropRequestBody(record: Record<string, unknown>, url: string): void {
  const request = isDict(record.request) ? record.request : undefined;
  if (!request) return;
  delete request.cookies;
  delete request.query_string;
  deleteSensitiveHeaders(request.headers);
  const transaction = typeof record.transaction === "string" ? record.transaction : "";
  const requestUrl = typeof request.url === "string" ? request.url : "";
  if (isMoneyOrAuthUrl(requestUrl) || isMoneyOrAuthUrl(transaction) || isMoneyOrAuthUrl(url)) {
    delete request.data;
  }
}

function dropBreadcrumbBody(record: Record<string, unknown>): void {
  const data = isDict(record.data) ? record.data : undefined;
  if (!data) return;
  const url = typeof data.url === "string" ? data.url : "";
  if (!isMoneyOrAuthUrl(url)) return;
  delete data.body;
  delete data.request_body;
  delete data.requestBody;
}

const BODY_ATTRIBUTE = /body|request_data/i;

function attributeText(value: unknown): string {
  if (typeof value === "string") return value;
  if (isDict(value) && typeof value.value === "string") return value.value;
  return "";
}

function dropSpanBodies(record: Record<string, unknown>): void {
  const attributes = isDict(record.attributes) ? record.attributes : undefined;
  if (!attributes) return;
  const parts = [
    record.name,
    record.description,
    attributes["http.url"],
    attributes.url,
    attributes["http.target"],
  ];
  const url = parts.map(attributeText).filter((part) => part.length > 0).join(" ");
  if (!isMoneyOrAuthUrl(url)) return;
  for (const key of Object.keys(attributes)) {
    if (BODY_ATTRIBUTE.test(key)) delete attributes[key];
  }
}

function dropMoneyAndAuthBodies(value: unknown): void {
  if (!isDict(value)) return;
  const url = typeof value.url === "string" ? value.url : "";
  dropRequestBody(value, url);
  dropBreadcrumbBody(value);
  dropSpanBodies(value);
  if (!Array.isArray(value.breadcrumbs)) return;
  for (const crumb of value.breadcrumbs) {
    if (isDict(crumb)) dropBreadcrumbBody(crumb);
  }
}

export function scrubSentryPayload<T>(payload: T): T {
  const scrubbed = scrubValue(payload, 0, new WeakSet()) as T;
  dropMoneyAndAuthBodies(scrubbed);
  return scrubbed;
}
