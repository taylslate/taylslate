import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const DEAL = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_DEAL = "99999999-9999-4999-8999-999999999999";
const LINE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EPISODE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHER_LINE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const SURFACE = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const IO = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const OTHER_IO = "12121212-1212-4212-8212-121212121212";
const HANDLE = "zzHandleSecret";
const PROFILE = "https://zz-profile.example/secret";

type Row = Record<string, unknown>;

const db = {
  insertion_orders: [] as Row[],
  io_line_items: [] as Row[],
  show_surfaces: [] as Row[],
};

const selects: Array<{ table: string; columns: string }> = [];
const updates: Array<{ table: string; payload: Row }> = [];
let updateThrow: string | null = null;

const mocks = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  getDealById: vi.fn(),
  getBrandProfileByUserId: vi.fn(),
  getShowProfileByUserId: vi.fn(),
  isShowsAdmin: vi.fn(),
  enforceRules: vi.fn(),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => mocks.getAuthenticatedUser(...args),
  getDealById: (...args: unknown[]) => mocks.getDealById(...args),
  getBrandProfileByUserId: (...args: unknown[]) => mocks.getBrandProfileByUserId(...args),
  getShowProfileByUserId: (...args: unknown[]) => mocks.getShowProfileByUserId(...args),
}));

vi.mock("@/lib/shows/can-edit-show", () => ({
  isShowsAdmin: (...args: unknown[]) => mocks.isShowsAdmin(...args),
}));

vi.mock("@/lib/security/rate-limit", () => ({
  enforceRules: (...args: unknown[]) => mocks.enforceRules(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from(table: string) {
      const filters: Array<{ op: "eq" | "in"; column: string; value: unknown }> = [];
      let mode: "select" | "update" = "select";
      let payload: Row = {};
      let limit = Number.POSITIVE_INFINITY;
      const rows = () => {
        const tableRows = db[table as keyof typeof db] ?? [];
        return tableRows.filter((row) =>
          filters.every((filter) => {
            if (filter.op === "eq") return row[filter.column] === filter.value;
            return Array.isArray(filter.value) && filter.value.includes(row[filter.column]);
          })
        ).slice(0, limit);
      };
      const api = {
        select(columns: string) {
          selects.push({ table, columns });
          return api;
        },
        update(row: Row) {
          mode = "update";
          payload = row;
          return api;
        },
        eq(column: string, value: unknown) {
          filters.push({ op: "eq", column, value });
          return api;
        },
        in(column: string, value: unknown) {
          filters.push({ op: "in", column, value });
          return api;
        },
        order() {
          return api;
        },
        limit(n: number) {
          limit = n;
          return api;
        },
        maybeSingle() {
          if (mode === "update" && updateThrow) {
            return Promise.reject(new Error(updateThrow));
          }
          if (mode === "update") {
            updates.push({ table, payload: { ...payload } });
            const hits = rows();
            for (const hit of hits) Object.assign(hit, payload);
            return Promise.resolve({ data: hits[0] ?? null, error: null });
          }
          return Promise.resolve({ data: rows()[0] ?? null, error: null });
        },
        then(resolve: (value: { data: Row[] | null; error: null }) => unknown, reject?: (err: unknown) => unknown) {
          try {
            return Promise.resolve({ data: rows(), error: null }).then(resolve, reject);
          } catch (err) {
            return Promise.reject(err).then(resolve, reject);
          }
        },
      };
      return api;
    },
  },
}));

import { GET, POST } from "./route";

const params = { params: Promise.resolve({ id: DEAL }) };

function deal(over: Row = {}) {
  return {
    id: DEAL,
    brand_id: "brand-user",
    agent_id: "agent-user",
    agency_id: null,
    brand_profile_id: "bp-1",
    show_profile_id: "sp-1",
    show_signed_at: "2026-12-01T00:00:00.000Z",
    brand_signed_at: "2026-12-02T00:00:00.000Z",
    status: "show_signed",
    ...over,
  };
}

function post(body: unknown, origin = "http://localhost") {
  return new Request(`http://localhost/api/deals/${DEAL}/delivery-proof`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin,
      host: "localhost",
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  selects.length = 0;
  updates.length = 0;
  updateThrow = null;
  db.insertion_orders = [{ id: IO, deal_id: DEAL, created_at: "2026-12-01T00:00:00.000Z" }];
  db.io_line_items = [
    {
      id: LINE,
      io_id: IO,
      show_surface_id: SURFACE,
      delivery_proof_url: null,
      delivery_proof_submitted_at: null,
    },
    {
      id: EPISODE,
      io_id: IO,
      show_surface_id: null,
      delivery_proof_url: null,
      delivery_proof_submitted_at: null,
    },
    {
      id: OTHER_LINE,
      io_id: OTHER_IO,
      show_surface_id: SURFACE,
      delivery_proof_url: null,
      delivery_proof_submitted_at: null,
    },
  ];
  db.show_surfaces = [{ id: SURFACE, handle: HANDLE, profile_url: PROFILE }];
  mocks.getAuthenticatedUser.mockReset();
  mocks.getDealById.mockReset();
  mocks.getBrandProfileByUserId.mockReset();
  mocks.getShowProfileByUserId.mockReset();
  mocks.isShowsAdmin.mockReset();
  mocks.enforceRules.mockReset();
  mocks.getAuthenticatedUser.mockResolvedValue({ id: "brand-user" });
  mocks.getDealById.mockResolvedValue(deal());
  mocks.getBrandProfileByUserId.mockResolvedValue({ id: "bp-1" });
  mocks.getShowProfileByUserId.mockResolvedValue(null);
  mocks.isShowsAdmin.mockResolvedValue(false);
  mocks.enforceRules.mockResolvedValue(null);
});

async function readJson(res: Response) {
  return res.json() as Promise<{
    error?: string;
    can_submit?: boolean;
    lines?: Array<{ handle: string | null; profile_url: string | null }>;
    ok?: boolean;
    delivery_proof_url?: string;
  }>;
}

describe("GET /api/deals/[id]/delivery-proof", () => {
  it("returns 401 without a session", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue(null);
    const res = await GET(new Request("http://localhost") as never, params);
    expect(res.status).toBe(401);
  });

  it("returns 404 for a non-party", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue({ id: "intruder" });
    mocks.getBrandProfileByUserId.mockResolvedValue({ id: "bp-other" });
    mocks.getShowProfileByUserId.mockResolvedValue({ id: "sp-other" });
    const res = await GET(new Request("http://localhost") as never, params);
    expect(res.status).toBe(404);
    expect(await readJson(res)).toEqual({ error: "Deal not found" });
    expect(selects.some((call) => call.table === "show_surfaces")).toBe(false);
  });

  it("hides social fields from a brand before both sides sign", async () => {
    mocks.getDealById.mockResolvedValue(deal({ brand_signed_at: null, status: "io_sent" }));
    const res = await GET(new Request("http://localhost") as never, params);
    expect(res.status).toBe(200);
    const body = await readJson(res);
    expect(body.lines?.every((line) => line.handle === null && line.profile_url === null)).toBe(true);
    const json = JSON.stringify(body);
    expect(json).not.toContain(HANDLE);
    expect(json).not.toContain(PROFILE);
    expect(selects.some((call) => call.table === "show_surfaces")).toBe(false);
  });

  it("hides social fields from a brand on a cancelled deal", async () => {
    mocks.getDealById.mockResolvedValue(deal({ status: "cancelled" }));
    const res = await GET(new Request("http://localhost") as never, params);
    const body = await readJson(res);
    expect(body.lines?.every((line) => line.handle === null && line.profile_url === null)).toBe(true);
    const json = JSON.stringify(body);
    expect(json).not.toContain(HANDLE);
    expect(json).not.toContain(PROFILE);
    expect(selects.some((call) => call.table === "show_surfaces")).toBe(false);
  });

  it("returns social fields to a brand after both sides sign", async () => {
    const res = await GET(new Request("http://localhost") as never, params);
    const body = await readJson(res);
    expect(body.can_submit).toBe(false);
    expect(body.lines?.[0]).toMatchObject({ handle: HANDLE, profile_url: PROFILE });
    expect(selects.some((call) => call.table === "show_surfaces" && call.columns.includes("handle"))).toBe(
      true
    );
  });

  it("returns social fields to the show side and an admin before and after unlock", async () => {
    const locked = deal({ brand_signed_at: null, status: "io_sent" });
    const open = deal();

    mocks.getAuthenticatedUser.mockResolvedValue({ id: "show-user" });
    mocks.getShowProfileByUserId.mockResolvedValue({ id: "sp-1" });
    mocks.getBrandProfileByUserId.mockResolvedValue(null);
    mocks.getDealById.mockResolvedValue(locked);
    const showLocked = await readJson(await GET(new Request("http://localhost") as never, params));
    expect(showLocked.can_submit).toBe(true);
    expect(showLocked.lines?.[0]?.handle).toBe(HANDLE);

    mocks.getDealById.mockResolvedValue(open);
    const showOpen = await readJson(await GET(new Request("http://localhost") as never, params));
    expect(showOpen.lines?.[0]?.profile_url).toBe(PROFILE);

    mocks.getAuthenticatedUser.mockResolvedValue({ id: "agent-user" });
    mocks.getShowProfileByUserId.mockResolvedValue(null);
    mocks.getDealById.mockResolvedValue(locked);
    const agentLocked = await readJson(await GET(new Request("http://localhost") as never, params));
    expect(agentLocked.can_submit).toBe(true);
    expect(agentLocked.lines?.[0]?.handle).toBe(HANDLE);

    mocks.getAuthenticatedUser.mockResolvedValue({ id: "admin-user" });
    mocks.isShowsAdmin.mockResolvedValue(true);
    mocks.getDealById.mockResolvedValue(locked);
    const adminLocked = await readJson(await GET(new Request("http://localhost") as never, params));
    expect(adminLocked.can_submit).toBe(false);
    expect(adminLocked.lines?.[0]?.handle).toBe(HANDLE);
    expect(adminLocked.lines?.[0]?.profile_url).toBe(PROFILE);

    mocks.getDealById.mockResolvedValue(open);
    const adminOpen = await readJson(await GET(new Request("http://localhost") as never, params));
    expect(adminOpen.lines?.[0]?.handle).toBe(HANDLE);
  });
});

describe("POST /api/deals/[id]/delivery-proof", () => {
  function asShow() {
    mocks.getAuthenticatedUser.mockResolvedValue({ id: "show-user" });
    mocks.getShowProfileByUserId.mockResolvedValue({ id: "sp-1" });
    mocks.getBrandProfileByUserId.mockResolvedValue(null);
  }

  it("returns 401 without a session", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue(null);
    const res = await POST(post({ line_item_id: LINE, url: "https://example.com/p" }) as never, params);
    expect(res.status).toBe(401);
    expect(updates).toHaveLength(0);
  });

  it("returns 404 for a non-party and for a brand", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue({ id: "intruder" });
    mocks.getBrandProfileByUserId.mockResolvedValue({ id: "bp-other" });
    const missing = await POST(post({ line_item_id: LINE, url: "https://example.com/p" }) as never, params);
    expect(missing.status).toBe(404);
    expect(await readJson(missing)).toEqual({ error: "Deal not found" });

    mocks.getAuthenticatedUser.mockResolvedValue({ id: "brand-user" });
    mocks.getBrandProfileByUserId.mockResolvedValue({ id: "bp-1" });
    const brand = await POST(post({ line_item_id: LINE, url: "https://example.com/p" }) as never, params);
    expect(brand.status).toBe(404);
    expect(updates).toHaveLength(0);
  });

  it("returns 404 for a line on another deal and for an episode line", async () => {
    asShow();
    db.insertion_orders.push({ id: OTHER_IO, deal_id: OTHER_DEAL, created_at: "2026-11-01T00:00:00.000Z" });
    const other = await POST(post({ line_item_id: OTHER_LINE, url: "https://example.com/p" }) as never, params);
    expect(other.status).toBe(404);
    const episode = await POST(post({ line_item_id: EPISODE, url: "https://example.com/p" }) as never, params);
    expect(episode.status).toBe(404);
    expect(updates).toHaveLength(0);
  });

  it("returns 409 before both sides have signed", async () => {
    asShow();
    mocks.getDealById.mockResolvedValue(deal({ brand_signed_at: null, status: "brand_signed" }));
    const res = await POST(post({ line_item_id: LINE, url: "https://example.com/p" }) as never, params);
    expect(res.status).toBe(409);
    expect(await readJson(res)).toEqual({ error: "Proof can be added after both sides sign." });
    expect(updates).toHaveLength(0);
  });

  it("returns 400 for urls that are not a public https link", async () => {
    asShow();
    for (const url of [
      "http://example.com/a",
      "javascript:alert(1)",
      "https://user:pass@example.com/a",
      "https://localhost/a",
      "https://127.0.0.1/a",
    ]) {
      const res = await POST(post({ line_item_id: LINE, url }) as never, params);
      expect(res.status).toBe(400);
      expect(await readJson(res)).toEqual({ error: "Use a full https link to the post." });
    }
    expect(updates).toHaveLength(0);
  });

  it("writes only the proof columns and overwrites on resubmit", async () => {
    asShow();
    const first = await POST(post({ line_item_id: LINE, url: "https://example.com/one" }) as never, params);
    expect(first.status).toBe(200);
    expect(await readJson(first)).toMatchObject({
      ok: true,
      delivery_proof_url: "https://example.com/one",
    });
    expect(Object.keys(updates[0].payload).sort()).toEqual([
      "delivery_proof_submitted_at",
      "delivery_proof_url",
    ]);
    const second = await POST(post({ line_item_id: LINE, url: "https://example.com/two" }) as never, params);
    expect(second.status).toBe(200);
    expect((await readJson(second)).delivery_proof_url).toBe("https://example.com/two");
    expect(db.io_line_items.find((row) => row.id === LINE)?.delivery_proof_url).toBe(
      "https://example.com/two"
    );
  });

  it("returns 429 and 503 from the limiter without writing", async () => {
    asShow();
    mocks.enforceRules.mockResolvedValueOnce(
      NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 })
    );
    const limited = await POST(post({ line_item_id: LINE, url: "https://example.com/p" }) as never, params);
    expect(limited.status).toBe(429);
    mocks.enforceRules.mockResolvedValueOnce(NextResponse.json({ error: "unavailable" }, { status: 503 }));
    const down = await POST(post({ line_item_id: LINE, url: "https://example.com/p" }) as never, params);
    expect(down.status).toBe(503);
    expect(updates).toHaveLength(0);
    expect(mocks.enforceRules).toHaveBeenCalledWith(
      expect.objectContaining({
        failureMode: "closed",
        rules: [expect.objectContaining({ bucket: "delivery_proof_user", max: 20, key: "show-user" })],
      })
    );
  });

  it("does not return a thrown database error", async () => {
    asShow();
    updateThrow = "secret database detail pq";
    const res = await POST(post({ line_item_id: LINE, url: "https://example.com/p" }) as never, params);
    expect(res.status).toBe(500);
    const json = JSON.stringify(await res.json());
    expect(json).not.toContain("secret database detail");
    expect(json).not.toContain("pq");
    expect(json).toContain("Could not save the proof link.");
  });

  it("does not mark delivered or charge", () => {
    const src = readFileSync(join(process.cwd(), "app/api/deals/[id]/delivery-proof/route.ts"), "utf8");
    expect(src).not.toContain("mark-delivered");
    expect(src).not.toContain("lib/payouts");
    expect(src).not.toContain("lib/airchecks");
    expect(src).not.toContain("lib/make-goods");
    const page = readFileSync(join(process.cwd(), "app/(dashboard)/deals/[id]/io/page.tsx"), "utf8");
    const dealRoute = readFileSync(join(process.cwd(), "app/api/deals/[id]/route.ts"), "utf8");
    expect(page).toContain("/api/deals/");
    expect(dealRoute).toContain("show_profile_id");
    expect(dealRoute).toContain("getShowProfileByUserId");
  });
});
