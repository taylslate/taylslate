import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/api/approvals/decide";
import {
  getAuthenticatedUser,
  getBrandProfileByUserId,
  getDealById,
  getShowProfileByUserId,
} from "@/lib/data/queries";
import { isRelayUnlocked } from "@/lib/relay/unlock";
import { enforceRules } from "@/lib/security/rate-limit";
import { isShowsAdmin } from "@/lib/shows/can-edit-show";
import { parseHttpsUrl } from "@/lib/shows/social-links";
import { supabaseAdmin } from "@/lib/supabase/admin";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOT_FOUND = { error: "Deal not found" };
const SAVE_ERROR = { error: "Could not save the proof link." };
const LOAD_ERROR = { error: "Could not load proof links." };

type DealAccess = {
  id: string;
  brand_id?: string | null;
  agent_id?: string | null;
  agency_id?: string | null;
  brand_profile_id?: string | null;
  show_profile_id?: string | null;
  show_signed_at?: string | null;
  brand_signed_at?: string | null;
  status?: string | null;
};

type LineRow = {
  id: string;
  io_id?: string;
  show_surface_id: string | null;
  delivery_proof_url?: string | null;
  delivery_proof_submitted_at?: string | null;
};

function json(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, { status });
}

function logCode(error: { code?: string } | null | undefined) {
  console.error("[delivery-proof]", error?.code ?? "unknown");
}

async function accessFor(userId: string, deal: DealAccess) {
  const [brandProfile, showProfile, admin] = await Promise.all([
    getBrandProfileByUserId(userId).catch(() => null),
    getShowProfileByUserId(userId).catch(() => null),
    isShowsAdmin(userId).catch(() => false),
  ]);
  const showSide =
    (!!deal.agent_id && deal.agent_id === userId) ||
    (!!deal.show_profile_id && showProfile?.id === deal.show_profile_id);
  const party =
    showSide ||
    admin ||
    deal.brand_id === userId ||
    (!!deal.agency_id && deal.agency_id === userId) ||
    (!!deal.brand_profile_id && brandProfile?.id === deal.brand_profile_id);
  return { party, showSide, admin };
}

async function latestIoId(dealId: string): Promise<string | null | "error"> {
  const { data, error } = await supabaseAdmin
    .from("insertion_orders")
    .select("id")
    .eq("deal_id", dealId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logCode(error);
    return "error";
  }
  const id = (data as { id?: string } | null)?.id;
  return typeof id === "string" ? id : null;
}

async function socialsBySurface(surfaceIds: string[]) {
  const map = new Map<string, { handle: string | null; profile_url: string | null }>();
  if (surfaceIds.length === 0) return map;
  const { data, error } = await supabaseAdmin
    .from("show_surfaces")
    .select("id, handle, profile_url")
    .in("id", surfaceIds);
  if (error) {
    logCode(error);
    return map;
  }
  for (const row of (data ?? []) as { id: string; handle: string | null; profile_url: string | null }[]) {
    map.set(row.id, { handle: row.handle ?? null, profile_url: row.profile_url ?? null });
  }
  return map;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) return json({ error: "Unauthorized" }, 401);

  const { id } = await params;
  let deal: DealAccess | null = null;
  try {
    deal = (await getDealById(id)) as DealAccess | null;
  } catch {
    console.error("[delivery-proof]", "failed");
    return json(LOAD_ERROR, 500);
  }
  if (!deal) return json(NOT_FOUND, 404);

  const access = await accessFor(user.id, deal);
  if (!access.party) return json(NOT_FOUND, 404);

  const ioId = await latestIoId(deal.id);
  if (ioId === "error") return json(LOAD_ERROR, 500);
  if (!ioId) {
    return json({ can_submit: access.showSide, lines: [] }, 200);
  }

  const { data, error } = await supabaseAdmin
    .from("io_line_items")
    .select("id, show_surface_id, delivery_proof_url, delivery_proof_submitted_at")
    .eq("io_id", ioId);
  if (error) {
    logCode(error);
    return json(LOAD_ERROR, 500);
  }

  const rows = ((data ?? []) as LineRow[]).filter((row) => !!row.show_surface_id);
  const socialsVisible = access.showSide || access.admin || isRelayUnlocked(deal);
  const socials = socialsVisible
    ? await socialsBySurface(rows.map((row) => row.show_surface_id as string))
    : null;

  return json(
    {
      can_submit: access.showSide,
      lines: rows.map((row) => {
        const social = socials?.get(row.show_surface_id as string);
        return {
          id: row.id,
          show_surface_id: row.show_surface_id,
          delivery_proof_url: row.delivery_proof_url ?? null,
          delivery_proof_submitted_at: row.delivery_proof_submitted_at ?? null,
          handle: socialsVisible ? (social?.handle ?? null) : null,
          profile_url: socialsVisible ? (social?.profile_url ?? null) : null,
        };
      }),
    },
    200
  );
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) return json({ error: "Unauthorized" }, 401);
  if (!isSameOriginRequest(request)) return json({ error: "Forbidden" }, 403);

  const limited = await enforceRules({
    failureMode: "closed",
    rules: [
      {
        bucket: "delivery_proof_user",
        key: user.id,
        max: 20,
        windowSeconds: 60 * 60,
      },
    ],
  });
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return json({ error: "Invalid JSON" }, 400);
  }
  const record = body as Record<string, unknown>;
  if (typeof record.line_item_id !== "string" || typeof record.url !== "string") {
    return json({ error: "Invalid JSON" }, 400);
  }
  const lineItemId = record.line_item_id.trim();
  if (!UUID_RE.test(lineItemId)) return json({ error: "Invalid JSON" }, 400);

  const { id } = await params;
  let deal: DealAccess | null = null;
  try {
    deal = (await getDealById(id)) as DealAccess | null;
  } catch {
    console.error("[delivery-proof]", "failed");
    return json(SAVE_ERROR, 500);
  }
  if (!deal) return json(NOT_FOUND, 404);

  const access = await accessFor(user.id, deal);
  if (!access.showSide) return json(NOT_FOUND, 404);

  const ioId = await latestIoId(deal.id);
  if (ioId === "error") return json(SAVE_ERROR, 500);
  if (!ioId) return json(NOT_FOUND, 404);

  let line: LineRow | null = null;
  try {
    const { data, error } = await supabaseAdmin
      .from("io_line_items")
      .select("id, io_id, show_surface_id")
      .eq("id", lineItemId)
      .eq("io_id", ioId)
      .maybeSingle();
    if (error) {
      logCode(error);
      return json(SAVE_ERROR, 500);
    }
    line = (data as LineRow | null) ?? null;
  } catch {
    console.error("[delivery-proof]", "failed");
    return json(SAVE_ERROR, 500);
  }
  if (!line?.show_surface_id) return json(NOT_FOUND, 404);

  if (!isRelayUnlocked(deal)) {
    return json({ error: "Proof can be added after both sides sign." }, 409);
  }

  const parsed = parseHttpsUrl(record.url);
  if (!parsed) return json({ error: "Use a full https link to the post." }, 400);

  try {
    const submittedAt = new Date().toISOString();
    const { data, error } = await supabaseAdmin
      .from("io_line_items")
      .update({
        delivery_proof_url: parsed,
        delivery_proof_submitted_at: submittedAt,
      })
      .eq("id", lineItemId)
      .eq("io_id", ioId)
      .select("delivery_proof_url, delivery_proof_submitted_at")
      .maybeSingle();
    if (error) {
      logCode(error);
      return json(SAVE_ERROR, 500);
    }
    const saved = data as {
      delivery_proof_url?: string | null;
      delivery_proof_submitted_at?: string | null;
    } | null;
    if (!saved) return json(SAVE_ERROR, 500);
    return json(
      {
        ok: true,
        delivery_proof_url: saved.delivery_proof_url ?? parsed,
        delivery_proof_submitted_at: saved.delivery_proof_submitted_at ?? submittedAt,
      },
      200
    );
  } catch {
    console.error("[delivery-proof]", "failed");
    return json(SAVE_ERROR, 500);
  }
}
