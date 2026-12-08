import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShowProfile } from "@/lib/data/types";
import type { ShowSurfaceDraft } from "@/lib/shows/surfaces";

type Row = Record<string, unknown>;

interface Filter {
  op: "eq" | "in" | "contains" | "ilike";
  column: string;
  value: unknown;
}

const db = {
  shows: [] as Row[],
  show_profiles: [] as Row[],
  profiles: [] as Row[],
  deals: [] as Row[],
  show_surfaces: [] as Row[],
  show_ownership_proofs: [] as Row[],
  agent_show_relationships: [] as Row[],
};

const filtersSeen: Array<{ table: string; filters: Filter[] }> = [];
const selectsSeen: Array<{ table: string; columns: string }> = [];

const { createShow, contactVisibleShowIds } = vi.hoisted(() => ({
  createShow: vi.fn(),
  contactVisibleShowIds: vi.fn(),
}));

function matches(row: Row, filters: Filter[]): boolean {
  return filters.every((filter) => {
    const cell = row[filter.column];
    if (filter.op === "eq") return cell === filter.value;
    if (filter.op === "in") return Array.isArray(filter.value) && filter.value.includes(cell);
    if (filter.op === "contains") {
      return (
        Array.isArray(cell) &&
        Array.isArray(filter.value) &&
        filter.value.every((item) => cell.includes(item))
      );
    }
    const wanted = String(filter.value).replace(/\\([\\%_])/g, "$1").toLowerCase();
    return typeof cell === "string" && cell.toLowerCase() === wanted;
  });
}

function rowsFor(table: string): Row[] {
  if (table === "shows") return db.shows;
  if (table === "show_profiles") return db.show_profiles;
  if (table === "profiles") return db.profiles;
  if (table === "deals") return db.deals;
  if (table === "show_surfaces") return db.show_surfaces;
  if (table === "show_ownership_proofs") return db.show_ownership_proofs;
  if (table === "agent_show_relationships") return db.agent_show_relationships;
  return [];
}

vi.mock("@/lib/data/queries", () => ({
  createShow: (...args: unknown[]) => createShow(...args),
}));

vi.mock("@/lib/relay/contact-visibility", () => ({
  contactVisibleShowIds: (...args: unknown[]) => contactVisibleShowIds(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    auth: {
      admin: {
        getUserById(id: string) {
          if (id !== "user-1") {
            return Promise.resolve({ data: { user: null }, error: null });
          }
          return Promise.resolve({
            data: {
              user: {
                id,
                email: "host@recovery.test",
                email_confirmed_at: "2026-01-01T00:00:00.000Z",
              },
            },
            error: null,
          });
        },
      },
    },
    from(table: string) {
      const filters: Filter[] = [];
      let mode: "select" | "insert" | "delete" | "update" = "select";
      let inserted: Row[] = [];
      let patch: Row | null = null;
      const api = {
        select(columns?: string) {
          if (typeof columns === "string") selectsSeen.push({ table, columns });
          return api;
        },
        insert(rows: Row[]) {
          mode = "insert";
          inserted = rows.map((row) => ({ ...row }));
          if (table === "show_surfaces") {
            for (const row of inserted) {
              if (!row.id) row.id = randomUUID();
              db.show_surfaces.push(row);
            }
          }
          return api;
        },
        update(row: Row) {
          mode = "update";
          patch = { ...row };
          return api;
        },
        delete() {
          mode = "delete";
          return api;
        },
        order() {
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
        contains(column: string, value: unknown) {
          filters.push({ op: "contains", column, value });
          return api;
        },
        ilike(column: string, value: unknown) {
          filters.push({ op: "ilike", column, value });
          return api;
        },
        limit() {
          return api;
        },
        maybeSingle() {
          filtersSeen.push({ table, filters: [...filters] });
          const hit = rowsFor(table).find((row) => matches(row, filters)) ?? null;
          return Promise.resolve({ data: hit, error: null });
        },
        then(
          resolve: (value: { data: Row[] | null; error: null }) => unknown,
          reject?: (err: unknown) => unknown
        ) {
          try {
            filtersSeen.push({ table, filters: [...filters] });
            if (mode === "insert") {
              return Promise.resolve({ data: inserted, error: null }).then(resolve, reject);
            }
            if (mode === "update" && patch) {
              const hits = rowsFor(table).filter((row) => matches(row, filters));
              for (const hit of hits) Object.assign(hit, patch);
              return Promise.resolve({ data: hits, error: null }).then(resolve, reject);
            }
            if (mode === "delete") {
              if (table === "show_surfaces") {
                db.show_surfaces = db.show_surfaces.filter((row) => !matches(row, filters));
              }
              return Promise.resolve({ data: [], error: null }).then(resolve, reject);
            }
            const hits = rowsFor(table).filter((row) => matches(row, filters));
            return Promise.resolve({ data: hits, error: null }).then(resolve, reject);
          } catch (err) {
            return Promise.reject(err).then(resolve, reject);
          }
        },
      };
      return api;
    },
  },
}));

import { findAudienceLeaks } from "@/lib/shows/audience-visibility";
import {
  fetchSurfaceAttachment,
  listPublishedSurfacesForShows,
  listPublishedSurfacesForViewer,
  replaceOwnerSurfaces,
} from "./show-surfaces";

const CATALOG = "11111111-1111-4111-8111-111111111111";
const OWNER_SHOW = "22222222-2222-4222-8222-222222222222";

function profile(over: Partial<ShowProfile> = {}): ShowProfile {
  return {
    id: "prof-1",
    user_id: "user-1",
    show_name: "Recovery Lab",
    platform: "podcast",
    podscan_id: "pd_recovery",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

function draft(): ShowSurfaceDraft {
  return {
    type: "newsletter",
    audience_size: 1000,
    format: "Dedicated",
    min_buy: null,
    creative_constraints: null,
    lead_time_days: null,
    posting_owner: "creator",
    price: 500,
    notes: null,
    published: false,
    handle: null,
    profile_url: null,
  };
}

beforeEach(() => {
  db.shows = [
    {
      id: CATALOG,
      podscan_id: "pd_recovery",
      slug: "recovery-lab",
      contact_email: "someone-else@recovery.test",
      data_sources: ["podscan"],
    },
  ];
  db.show_profiles = [{ id: "prof-1", user_id: "user-1" }];
  db.profiles = [{ id: "user-1", email: "host@recovery.test" }];
  db.deals = [];
  db.show_surfaces = [];
  db.show_ownership_proofs = [];
  db.agent_show_relationships = [];
  filtersSeen.length = 0;
  selectsSeen.length = 0;
  contactVisibleShowIds.mockReset();
  contactVisibleShowIds.mockResolvedValue(new Set());
  createShow.mockReset();
  createShow.mockResolvedValue({ id: "created-show" });
});

describe("replaceOwnerSurfaces catalog show", () => {
  it("does not attach a catalog show that only shares a podscan id", async () => {
    const saved = await replaceOwnerSurfaces("user-1", "host@recovery.test", profile(), [draft()]);
    expect(saved?.[0]?.show_id).toBe("created-show");
    expect(createShow).toHaveBeenCalledOnce();
    expect(filtersSeen.some((call) => call.filters.some((filter) => filter.column === "podscan_id"))).toBe(
      false
    );
  });

  it("does not attach a catalog show from a deal profile id alone", async () => {
    db.deals = [{ show_id: CATALOG, show_profile_id: "prof-1" }];
    const saved = await replaceOwnerSurfaces("user-1", "host@recovery.test", profile(), [draft()]);
    expect(saved?.[0]?.show_id).toBe("created-show");
    expect(createShow).toHaveBeenCalledOnce();
    expect(filtersSeen.some((call) => call.filters.some((filter) => filter.column === "podscan_id"))).toBe(
      false
    );
  });

  it("attaches the catalog show a verified proof grants", async () => {
    db.show_ownership_proofs = [
      { show_id: CATALOG, user_id: "user-1", status: "verified" },
    ];
    const saved = await replaceOwnerSurfaces("user-1", "host@recovery.test", profile(), [draft()]);
    expect(saved?.[0]?.show_id).toBe(CATALOG);
    expect(createShow).not.toHaveBeenCalled();
  });

  it("attaches the show_owner row whose contact email matches the login", async () => {
    db.shows.push({
      id: OWNER_SHOW,
      podscan_id: "pd_other",
      slug: "owner-user-1",
      contact_email: "host@recovery.test",
      data_sources: ["show_owner"],
    });
    const saved = await replaceOwnerSurfaces("user-1", "host@recovery.test", profile(), [draft()]);
    expect(saved?.[0]?.show_id).toBe(OWNER_SHOW);
    expect(createShow).not.toHaveBeenCalled();
  });

  it("escapes ilike wildcards in the owner email", async () => {
    db.profiles[0].email = "host_a%@recovery.test";
    await replaceOwnerSurfaces("user-1", "host_a%@recovery.test", profile(), [draft()]);
    const ilike = filtersSeen
      .flatMap((call) => call.filters)
      .find((filter) => filter.op === "ilike" && filter.column === "contact_email");
    expect(ilike?.value).toBe("host\\_a\\%@recovery.test");
  });
});

function storedSurface(over: Row = {}): Row {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    show_id: "show-1",
    owner_user_id: "user-1",
    type: "instagram",
    audience_size: 100,
    format: null,
    min_buy: null,
    creative_constraints: null,
    lead_time_days: null,
    posting_owner: "creator",
    price: 20,
    notes: null,
    published: true,
    handle: "zz-hidden-handle",
    profile_url: "https://zz-hidden.example/p",
    ...over,
  };
}

describe("replaceOwnerSurfaces keeps surface ids", () => {
  it("updates in place on a second save and deletes only the removed row", async () => {
    const first = await replaceOwnerSurfaces("user-1", "host@recovery.test", profile(), [
      draft(),
      { ...draft(), type: "x", handle: "one" },
    ]);
    expect(first).toHaveLength(2);
    const ids = (first ?? []).map((row) => row.id).sort();
    expect(new Set(ids).size).toBe(2);

    const second = await replaceOwnerSurfaces("user-1", "host@recovery.test", profile(), [
      { ...draft(), id: ids[0], handle: "kept" },
      { ...draft(), id: ids[1], type: "x", handle: "one" },
    ]);
    expect((second ?? []).map((row) => row.id).sort()).toEqual(ids);
    expect(second?.find((row) => row.id === ids[0])?.handle).toBe("kept");

    const third = await replaceOwnerSurfaces("user-1", "host@recovery.test", profile(), [
      { ...draft(), id: ids[0], handle: "kept" },
    ]);
    expect(third).toHaveLength(1);
    expect(third?.[0]?.id).toBe(ids[0]);
    expect(db.show_surfaces.map((row) => row.id)).toEqual([ids[0]]);
  });
});

describe("listPublishedSurfacesForShows social gate", () => {
  it("nulls handle and profile_url when the viewer is not in the visible set", async () => {
    db.show_surfaces = [storedSurface()];
    contactVisibleShowIds.mockResolvedValue(new Set());
    const result = await listPublishedSurfacesForShows(["show-1"], "brand-user");
    expect(result["show-1"]?.[0]?.handle).toBeNull();
    expect(result["show-1"]?.[0]?.profile_url).toBeNull();
    const json = JSON.stringify(result);
    expect(json).not.toContain("zz-hidden-handle");
    expect(json).not.toContain("https://zz-hidden.example/p");
  });

  it("masks every group and does not trust contactVisibleShowIds without a viewer", async () => {
    db.show_surfaces = [storedSurface()];
    for (const viewer of [undefined, null, ""]) {
      contactVisibleShowIds.mockClear();
      const result = await listPublishedSurfacesForShows(["show-1"], viewer);
      expect(contactVisibleShowIds).not.toHaveBeenCalled();
      expect(result["show-1"]?.[0]?.handle).toBeNull();
      expect(JSON.stringify(result)).not.toContain("zz-hidden-handle");
    }
  });

  it("masks every group when contactVisibleShowIds throws", async () => {
    db.show_surfaces = [storedSurface()];
    contactVisibleShowIds.mockImplementation(() => {
      throw new Error("visibility failed");
    });
    const result = await listPublishedSurfacesForShows(["show-1"], "brand-user");
    expect(result["show-1"]?.[0]?.handle).toBeNull();
    expect(result["show-1"]?.[0]?.profile_url).toBeNull();
    expect(JSON.stringify(result)).not.toContain("zz-hidden-handle");
  });

  it("returns the values when the viewer is in the visible set", async () => {
    db.show_surfaces = [storedSurface({ handle: "owner-handle", profile_url: "https://visible.example/a" })];
    contactVisibleShowIds.mockResolvedValue(new Set(["show-1"]));
    const result = await listPublishedSurfacesForShows(["show-1"], "brand-user");
    expect(result["show-1"]?.[0]?.handle).toBe("owner-handle");
    expect(result["show-1"]?.[0]?.profile_url).toBe("https://visible.example/a");
  });

  it("masks only the show that is not visible", async () => {
    db.shows = [
      { id: "show-a", podscan_id: null },
      { id: "show-b", podscan_id: null },
    ];
    db.show_surfaces = [
      storedSurface({
        id: "11111111-1111-4111-8111-111111111111",
        show_id: "show-a",
        handle: "visible-handle",
        profile_url: "https://visible.example/a",
      }),
      storedSurface({
        id: "22222222-2222-4222-8222-222222222222",
        show_id: "show-b",
        handle: "masked-handle",
        profile_url: "https://masked.example/b",
      }),
    ];
    contactVisibleShowIds.mockResolvedValue(new Set(["show-a"]));
    const result = await listPublishedSurfacesForShows(["show-a", "show-b"], "brand-user");
    expect(result["show-a"]?.[0]?.handle).toBe("visible-handle");
    expect(result["show-b"]?.[0]?.handle).toBeNull();
    expect(result["show-b"]?.[0]?.profile_url).toBeNull();
    const hidden = JSON.stringify(result["show-b"]);
    expect(hidden).not.toContain("masked-handle");
    expect(hidden).not.toContain("https://masked.example/b");
  });

  it("masks an aliased owner row by the catalog id", async () => {
    db.shows = [
      { id: "catalog", podscan_id: "pd_alias" },
      { id: "private", podscan_id: "pd_alias" },
    ];
    db.show_surfaces = [
      storedSurface({
        show_id: "private",
        handle: "zz-alias-handle",
        profile_url: "https://zz-alias.example/p",
      }),
    ];
    contactVisibleShowIds.mockResolvedValue(new Set());
    const masked = await listPublishedSurfacesForShows(["catalog"], "brand-user");
    expect(masked.catalog?.[0]?.show_id).toBe("private");
    expect(masked.catalog?.[0]?.handle).toBeNull();
    expect(JSON.stringify(masked)).not.toContain("zz-alias-handle");
    expect(JSON.stringify(masked)).not.toContain("https://zz-alias.example/p");

    contactVisibleShowIds.mockResolvedValue(new Set(["catalog"]));
    const open = await listPublishedSurfacesForShows(["catalog"], "brand-user");
    expect(open.catalog?.[0]?.handle).toBe("zz-alias-handle");
  });
});

describe("fetchSurfaceAttachment", () => {
  it("does not select or return handle or profile_url", async () => {
    const surfaceId = "33333333-3333-4333-8333-333333333333";
    db.shows = [{ id: "show-1", name: "Daily", platform: "podcast" }];
    db.show_surfaces = [
      storedSurface({
        id: surfaceId,
        show_id: "show-1",
        handle: "zz-attach-handle",
        profile_url: "https://zz-attach.example/p",
      }),
    ];
    const result = await fetchSurfaceAttachment("show-1", [surfaceId]);
    expect(result.ok).toBe(true);
    const surfaceSelects = selectsSeen.filter((call) => call.table === "show_surfaces");
    expect(surfaceSelects.length).toBeGreaterThan(0);
    for (const call of surfaceSelects) {
      expect(call.columns).not.toContain("handle");
      expect(call.columns).not.toContain("profile_url");
    }
    const json = JSON.stringify(result);
    expect(json).not.toContain("handle");
    expect(json).not.toContain("profile_url");
    expect(json).not.toContain("zz-attach-handle");
    expect(json).not.toContain("https://zz-attach.example/p");
  });
});

function secondArg(args: string): boolean {
  let depth = 0;
  for (const ch of args) {
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
    else if (ch === "," && depth === 0) return true;
  }
  return false;
}

function awaitCalls(source: string, needle = "await listPublishedSurfacesForShows("): string[] {
  const calls: string[] = [];
  let from = 0;
  while (from < source.length) {
    const at = source.indexOf(needle, from);
    if (at < 0) break;
    let depth = 1;
    let i = at + needle.length;
    for (; i < source.length && depth > 0; i += 1) {
      if (source[i] === "(") depth += 1;
      else if (source[i] === ")") depth -= 1;
    }
    calls.push(source.slice(at + needle.length, i - 1));
    from = i;
  }
  return calls;
}

function walkTs(dir: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === ".git") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walkTs(full, out);
    else if (name.endsWith(".ts") || name.endsWith(".tsx")) out.push(full);
  }
}

describe("listPublishedSurfacesForViewer audience", () => {
  it("nulls audience_size for a brand and keeps it for the owner", async () => {
    db.shows = [{ id: "show-1", podscan_id: null }];
    db.show_surfaces = [storedSurface({ audience_size: 4000 })];
    const brand = await listPublishedSurfacesForViewer(["show-1"], "brand-user");
    expect(brand["show-1"]?.[0]?.audience_size).toBeNull();
    expect(brand["show-1"]?.[0]?.price).toBe(20);
    expect(findAudienceLeaks(brand)).toEqual([]);

    db.agent_show_relationships = [
      { show_id: "show-1", agent_id: "user-1", status: "approved" },
    ];
    const owner = await listPublishedSurfacesForViewer(["show-1"], "user-1");
    expect(owner["show-1"]?.[0]?.audience_size).toBe(4000);
  });
});

describe("published surface call sites", () => {
  it("passes a viewer id at every call and does not select social columns elsewhere", () => {
    const root = process.cwd();
    const files: string[] = [];
    walkTs(root, files);
    const sources = files.filter((file) => !file.endsWith(".test.ts") && !file.endsWith(".test.tsx"));
    const calls = sources.flatMap((file) =>
      awaitCalls(readFileSync(file, "utf8")).map((args) => ({ file, args }))
    );
    expect(calls).toHaveLength(1);
    expect(calls.every((call) => secondArg(call.args))).toBe(true);
    const viewerCalls = sources.flatMap((file) =>
      awaitCalls(readFileSync(file, "utf8"), "await listPublishedSurfacesForViewer(").map((args) => ({
        file,
        args,
      }))
    );
    expect(viewerCalls).toHaveLength(3);
    expect(viewerCalls.every((call) => secondArg(call.args))).toBe(true);

    const allowed = new Set([
      "lib/data/show-surfaces.ts",
      "app/api/deals/[id]/delivery-proof/route.ts",
    ]);
    const pattern =
      /\.from\(\s*["']show_surfaces["']\s*\)[\s\S]{0,500}?\.select\(\s*["'`]([^"'`]*)["'`]/g;
    const leaks: string[] = [];
    for (const file of files) {
      const rel = file.slice(root.length + 1);
      if (allowed.has(rel)) continue;
      const source = readFileSync(file, "utf8");
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(source))) {
        if (match[1].includes("handle") || match[1].includes("profile_url")) leaks.push(rel);
      }
    }
    expect(leaks).toEqual([]);
  });
});
