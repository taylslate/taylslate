// Read-only monthly brand statement. Not an invoice and not a charge.
// Months are UTC. Rows are verified IO lines with a charged payment
// whose charged_at falls in the month. chargeForEpisode writes
// status succeeded or pending for a charge that happened.

import { adTypeLabel, isAdType, type AdType } from "@/lib/deals/ad-type";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const STATEMENT_FOOTER =
  "This statement summarizes charges already made to your card on file when each read was verified. It is not an invoice and nothing is due.";

export const CHARGED_PAYMENT_STATUSES = ["succeeded", "pending"] as const;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isStatementMonth(value: string): boolean {
  return MONTH_RE.test(value);
}

export function monthWindow(month: string): { start: string; end: string; label: string } | null {
  const match = MONTH_RE.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const end = new Date(Date.UTC(year, monthIndex + 1, 1));
  const label = start.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return { start: start.toISOString(), end: end.toISOString(), label };
}

export function previousUtcMonth(now = new Date()): string {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const previous = new Date(Date.UTC(year, month - 1, 1));
  const y = previous.getUTCFullYear();
  const m = String(previous.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export interface StatementRead {
  chargeDate: string;
  showName: string;
  ioNumber: string;
  adTypeLabel: string;
  readLabel: string | null;
  verifiedSoFar: number | null;
  ioRateCents: number;
  platformFeeCents: number;
  totalChargedCents: number;
  dealId: string;
}

export interface StatementDealTotal {
  dealId: string;
  dealLabel: string;
  ioNumber: string;
  adTypeLabel: string;
  reads: number;
  totalChargedCents: number;
}

export interface MonthlyStatement {
  month: string;
  monthLabel: string;
  reads: StatementRead[];
  deals: StatementDealTotal[];
  readCount: number;
  totalChargedCents: number;
  footer: string;
  emailsStopped: boolean;
}

interface DealScopeRow {
  id: string;
  ad_type: string | null;
  num_episodes: number | null;
  brand_id: string | null;
  agency_id: string | null;
  brand_profile_id: string | null;
}

interface IoRow {
  id: string;
  deal_id: string;
  io_number: string | null;
}

interface LineRow {
  id: string;
  io_id: string;
  show_name: string | null;
  gross_rate: number | string | null;
  verified: boolean | null;
  post_date: string | null;
}

interface PaymentRow {
  id: string;
  deal_id: string;
  io_line_item_id: string | null;
  amount_charged_cents: number | null;
  application_fee_amount_cents: number | null;
  charged_at: string | null;
  status: string | null;
}

function cents(value: number | string | null | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}

function grossCents(value: number | string | null | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function dealInScope(
  deal: { brand_id?: string | null; agency_id?: string | null; brand_profile_id?: string | null },
  userId: string,
  brandProfileIds: readonly string[]
): boolean {
  if (deal.brand_id === userId || deal.agency_id === userId) return true;
  return !!deal.brand_profile_id && brandProfileIds.includes(deal.brand_profile_id);
}

export function assembleStatement(input: {
  month: string;
  monthLabel: string;
  emailsStopped: boolean;
  deals: DealScopeRow[];
  orders: IoRow[];
  lines: LineRow[];
  payments: PaymentRow[];
  userId: string;
  brandProfileIds: readonly string[];
  windowStart: string;
  windowEnd: string;
}): MonthlyStatement {
  const deals = input.deals.filter((deal) => dealInScope(deal, input.userId, input.brandProfileIds));
  const dealIds = new Set(deals.map((deal) => deal.id));
  const orders = input.orders.filter((order) => dealIds.has(order.deal_id));
  const orderIds = new Set(orders.map((order) => order.id));
  const lines = input.lines.filter((line) => orderIds.has(line.io_id));
  const lineById = new Map(lines.map((line) => [line.id, line]));
  const orderById = new Map(orders.map((order) => [order.id, order]));
  const dealById = new Map(deals.map((deal) => [deal.id, deal]));

  const linesByDeal = new Map<string, LineRow[]>();
  for (const line of lines) {
    const order = orderById.get(line.io_id);
    if (!order) continue;
    const list = linesByDeal.get(order.deal_id) ?? [];
    list.push(line);
    linesByDeal.set(order.deal_id, list);
  }
  for (const list of linesByDeal.values()) {
    list.sort((a, b) => (a.post_date ?? "").localeCompare(b.post_date ?? "") || a.id.localeCompare(b.id));
  }

  const reads: StatementRead[] = [];
  for (const payment of input.payments) {
    if (!dealIds.has(payment.deal_id)) continue;
    if (!payment.io_line_item_id || !payment.charged_at) continue;
    if (!CHARGED_PAYMENT_STATUSES.includes(payment.status as (typeof CHARGED_PAYMENT_STATUSES)[number])) {
      continue;
    }
    if (payment.charged_at < input.windowStart || payment.charged_at >= input.windowEnd) continue;
    const line = lineById.get(payment.io_line_item_id);
    if (!line || line.verified !== true) continue;
    const order = orderById.get(line.io_id);
    const deal = dealById.get(payment.deal_id);
    if (!order || !deal) continue;
    const adType: AdType = isAdType(deal.ad_type) ? deal.ad_type : "host_read";
    const ordered = linesByDeal.get(deal.id) ?? [];
    const index = ordered.findIndex((item) => item.id === line.id);
    const verifiedSoFar = ordered.filter((item) => item.verified === true).length;
    const packageRead = adType === "package";
    reads.push({
      chargeDate: payment.charged_at,
      showName: line.show_name ?? "Show",
      ioNumber: order.io_number ?? "",
      adTypeLabel: adTypeLabel(adType),
      readLabel: packageRead ? `Read ${index + 1} of ${deal.num_episodes ?? ordered.length}` : null,
      verifiedSoFar: packageRead ? verifiedSoFar : null,
      ioRateCents: grossCents(line.gross_rate),
      platformFeeCents: cents(payment.application_fee_amount_cents),
      totalChargedCents: cents(payment.amount_charged_cents),
      dealId: deal.id,
    });
  }
  reads.sort((a, b) => a.chargeDate.localeCompare(b.chargeDate) || a.dealId.localeCompare(b.dealId));

  const groups = new Map<string, StatementDealTotal>();
  for (const read of reads) {
    const current = groups.get(read.dealId);
    if (!current) {
      groups.set(read.dealId, {
        dealId: read.dealId,
        dealLabel: read.showName,
        ioNumber: read.ioNumber,
        adTypeLabel: read.adTypeLabel,
        reads: 1,
        totalChargedCents: read.totalChargedCents,
      });
      continue;
    }
    current.reads += 1;
    current.totalChargedCents += read.totalChargedCents;
  }

  return {
    month: input.month,
    monthLabel: input.monthLabel,
    reads,
    deals: [...groups.values()],
    readCount: reads.length,
    totalChargedCents: reads.reduce((sum, read) => sum + read.totalChargedCents, 0),
    footer: STATEMENT_FOOTER,
    emailsStopped: input.emailsStopped,
  };
}

async function readOrThrow<T>(query: PromiseLike<{ data: T | null; error: { code?: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) {
    console.error("[statements] read failed", error.code ?? "unknown");
    throw new Error("Statement lookup failed.");
  }
  return (data ?? []) as T;
}

export async function buildMonthlyStatement(input: {
  userId: string;
  month: string;
}): Promise<MonthlyStatement> {
  const window = monthWindow(input.month);
  if (!window) throw new Error("Statement lookup failed.");

  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("brand_statement_opt_out_at")
    .eq("id", input.userId)
    .maybeSingle<{ brand_statement_opt_out_at: string | null }>();
  if (profileError) {
    console.error("[statements] profile read failed", profileError.code ?? "unknown");
    throw new Error("Statement lookup failed.");
  }

  const brandProfiles = await readOrThrow<Array<{ id: string }>>(
    supabaseAdmin.from("brand_profiles").select("id").eq("user_id", input.userId)
  );
  const brandProfileIds = (brandProfiles ?? []).map((row) => row.id).filter(Boolean);
  const filters = [`brand_id.eq.${input.userId}`, `agency_id.eq.${input.userId}`];
  if (brandProfileIds.length > 0) {
    filters.push(`brand_profile_id.in.(${brandProfileIds.join(",")})`);
  }

  const deals = await readOrThrow<DealScopeRow[]>(
    supabaseAdmin
      .from("deals")
      .select("id,ad_type,num_episodes,brand_id,agency_id,brand_profile_id")
      .or(filters.join(","))
  );
  const dealIds = (deals ?? []).map((deal) => deal.id);
  if (dealIds.length === 0) {
    return assembleStatement({
      month: input.month,
      monthLabel: window.label,
      emailsStopped: profile?.brand_statement_opt_out_at != null,
      deals: [],
      orders: [],
      lines: [],
      payments: [],
      userId: input.userId,
      brandProfileIds,
      windowStart: window.start,
      windowEnd: window.end,
    });
  }

  const orders = await readOrThrow<IoRow[]>(
    supabaseAdmin.from("insertion_orders").select("id,deal_id,io_number").in("deal_id", dealIds)
  );
  const orderIds = (orders ?? []).map((order) => order.id);
  const lines = orderIds.length
    ? await readOrThrow<LineRow[]>(
        supabaseAdmin
          .from("io_line_items")
          .select("id,io_id,show_name,gross_rate,verified,post_date")
          .in("io_id", orderIds)
      )
    : [];
  const payments = await readOrThrow<PaymentRow[]>(
    supabaseAdmin
      .from("payments")
      .select(
        "id,deal_id,io_line_item_id,amount_charged_cents,application_fee_amount_cents,charged_at,status"
      )
      .in("deal_id", dealIds)
      .in("status", [...CHARGED_PAYMENT_STATUSES])
      .gte("charged_at", window.start)
      .lt("charged_at", window.end)
  );

  return assembleStatement({
    month: input.month,
    monthLabel: window.label,
    emailsStopped: profile?.brand_statement_opt_out_at != null,
    deals: deals ?? [],
    orders: orders ?? [],
    lines,
    payments: payments ?? [],
    userId: input.userId,
    brandProfileIds,
    windowStart: window.start,
    windowEnd: window.end,
  });
}

/** Buyer profile ids with at least one verified, charged read in the month. */
export async function statementRecipientIds(month: string): Promise<string[]> {
  const window = monthWindow(month);
  if (!window) return [];
  const payments = await readOrThrow<Array<{ deal_id: string; io_line_item_id: string | null; status: string | null; charged_at: string | null }>>(
    supabaseAdmin
      .from("payments")
      .select("deal_id,io_line_item_id,status,charged_at")
      .in("status", [...CHARGED_PAYMENT_STATUSES])
      .gte("charged_at", window.start)
      .lt("charged_at", window.end)
  );
  const dealIds = [...new Set((payments ?? []).map((row) => row.deal_id).filter(Boolean))];
  if (dealIds.length === 0) return [];
  const lineIds = [...new Set((payments ?? []).map((row) => row.io_line_item_id).filter((id): id is string => !!id))];
  const verified = lineIds.length
    ? await readOrThrow<Array<{ id: string; verified: boolean | null }>>(
        supabaseAdmin.from("io_line_items").select("id,verified").in("id", lineIds).eq("verified", true)
      )
    : [];
  const verifiedIds = new Set((verified ?? []).filter((row) => row.verified === true).map((row) => row.id));
  const chargedDealIds = [
    ...new Set(
      (payments ?? [])
        .filter((row) => row.io_line_item_id && verifiedIds.has(row.io_line_item_id))
        .map((row) => row.deal_id)
    ),
  ];
  if (chargedDealIds.length === 0) return [];
  const deals = await readOrThrow<Array<{ brand_id: string | null; agency_id: string | null }>>(
    supabaseAdmin.from("deals").select("brand_id,agency_id").in("id", chargedDealIds)
  );
  const ids = new Set<string>();
  for (const deal of deals ?? []) {
    if (deal.brand_id) ids.add(deal.brand_id);
    if (deal.agency_id) ids.add(deal.agency_id);
  }
  return [...ids];
}
