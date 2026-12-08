// Mask invoice contact fields for the signed-in viewer.
// bill_to_email is always hidden. from_email (the publisher contact)
// stays hidden until the caller is an admin, the publisher side, or
// the deal is an unlocked Wave 12 relay. A missing deal stays masked.
// Server only. Do not import this module from a client component.

import { getShowProfileByUserId } from "@/lib/data/queries";
import { MASKED_CONTACT, revealPublisherContact } from "@/lib/relay/io-contact";
import { isShowsAdmin } from "@/lib/shows/can-edit-show";
import { supabaseAdmin } from "@/lib/supabase/admin";

const DEAL_COLUMNS =
  "id, agent_id, brand_id, agency_id, outreach_id, show_profile_id, show_signed_at, brand_signed_at, status";

export type InvoiceMaskContext = {
  revealPublisher: boolean;
};

type InvoiceContact = {
  io_id?: string | null;
  bill_to_email?: string | null;
  from_email?: string | null;
};

type InvoiceDealRow = {
  id: string;
  agent_id: string | null;
  brand_id: string | null;
  agency_id: string | null;
  outreach_id: unknown;
  show_profile_id: string | null;
  show_signed_at: string | null;
  brand_signed_at: string | null;
  status: string | null;
};

export function maskInvoiceForViewer<T extends InvoiceContact>(
  invoice: T,
  ctx: InvoiceMaskContext
): T {
  return {
    ...invoice,
    bill_to_email: MASKED_CONTACT,
    from_email: ctx.revealPublisher ? invoice.from_email : MASKED_CONTACT,
  };
}

function asDeal(value: unknown): InvoiceDealRow | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  const deal = row as Partial<InvoiceDealRow>;
  if (typeof deal.id !== "string" || deal.id.length === 0) return null;
  return {
    id: deal.id,
    agent_id: typeof deal.agent_id === "string" ? deal.agent_id : null,
    brand_id: typeof deal.brand_id === "string" ? deal.brand_id : null,
    agency_id: typeof deal.agency_id === "string" ? deal.agency_id : null,
    outreach_id: deal.outreach_id ?? null,
    show_profile_id: typeof deal.show_profile_id === "string" ? deal.show_profile_id : null,
    show_signed_at: typeof deal.show_signed_at === "string" ? deal.show_signed_at : null,
    brand_signed_at: typeof deal.brand_signed_at === "string" ? deal.brand_signed_at : null,
    status: typeof deal.status === "string" ? deal.status : null,
  };
}

function revealForDeal(
  deal: InvoiceDealRow,
  userId: string,
  admin: boolean,
  showProfileId: string | null
): boolean {
  if (admin) return true;
  if (deal.agent_id === userId) return true;
  if (showProfileId && deal.show_profile_id === showProfileId) return true;
  return revealPublisherContact(deal, userId, false);
}

async function publisherRevealByIo(
  ioIds: string[],
  userId: string
): Promise<Map<string, boolean>> {
  const reveal = new Map<string, boolean>();
  const unique = [...new Set(ioIds.filter((id) => id.length > 0))];
  if (!userId || unique.length === 0) return reveal;

  const [admin, showProfile] = await Promise.all([
    isShowsAdmin(userId),
    getShowProfileByUserId(userId),
  ]);
  const showProfileId = showProfile?.id ?? null;

  const { data, error } = await supabaseAdmin
    .from("insertion_orders")
    .select(`id, deals!deal_id(${DEAL_COLUMNS})`)
    .in("id", unique);

  if (error) {
    const message =
      typeof error.message === "string" && error.message.length > 0
        ? error.message
        : "Unknown error";
    throw new Error(message);
  }

  for (const row of data ?? []) {
    const ioId = typeof row.id === "string" ? row.id : "";
    if (!ioId) continue;
    const deal = asDeal((row as { deals?: unknown }).deals);
    reveal.set(ioId, deal ? revealForDeal(deal, userId, admin, showProfileId) : false);
  }
  return reveal;
}

export async function maskInvoicesForViewer<T extends InvoiceContact>(
  invoices: T[],
  userId: string
): Promise<T[]> {
  const revealByIo = await publisherRevealByIo(
    invoices.map((invoice) => (typeof invoice.io_id === "string" ? invoice.io_id : "")),
    userId
  );
  return invoices.map((invoice) =>
    maskInvoiceForViewer(invoice, {
      revealPublisher:
        typeof invoice.io_id === "string" && revealByIo.get(invoice.io_id) === true,
    })
  );
}
