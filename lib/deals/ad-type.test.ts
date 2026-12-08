import { beforeEach, describe, expect, it, vi } from "vitest";

const from = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: { from: (...args: unknown[]) => from(...args) },
}));

import { isAdType, isAdTypeEnabled, isMissingAdTypeColumn, setDealAdType } from "./ad-type";

function chain(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.update = vi.fn(self);
  builder.maybeSingle = vi.fn(async () => result);
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return builder;
}

describe("ad type helpers", () => {
  it("enables host read and package and keeps impression named but off", () => {
    expect(isAdType("impression")).toBe(true);
    expect(isAdTypeEnabled("impression")).toBe(false);
    expect(isAdTypeEnabled("package")).toBe(true);
    expect(isAdType("nope")).toBe(false);
  });

  it("recognizes a missing ad_type column and ignores other database errors", () => {
    expect(isMissingAdTypeColumn(null)).toBe(false);
    expect(isMissingAdTypeColumn({ code: "42703", message: "column deals.ad_type does not exist" })).toBe(true);
    expect(isMissingAdTypeColumn({ code: "42703", message: "column deals.brand_id does not exist" })).toBe(false);
    expect(isMissingAdTypeColumn({ code: "PGRST204", message: "Could not find the 'ad_type' column of 'deals' in the schema cache" })).toBe(true);
    expect(isMissingAdTypeColumn({ code: "PGRST204", message: "Could not find the 'notes' column" })).toBe(false);
    expect(isMissingAdTypeColumn({ code: "42501", message: "permission denied for table deals" })).toBe(false);
  });
});

describe("setDealAdType", () => {
  beforeEach(() => {
    from.mockReset();
  });

  it("refuses impression before any write", async () => {
    const result = await setDealAdType("deal-1", "impression");
    expect(result).toEqual({ ok: false, error: "This ad type is not available." });
    expect(from).not.toHaveBeenCalled();
  });

  it("refuses once an IO is sent or the deal has left planning", async () => {
    from.mockImplementation((table: string) => {
      if (table === "deals") {
        return chain({
          data: { id: "deal-1", status: "planning", docusign_envelope_id: null },
          error: null,
        });
      }
      return chain({
        data: [{ sent_at: "2026-12-01T00:00:00Z", status: "sent" }],
        error: null,
      });
    });
    const sent = await setDealAdType("deal-1", "package");
    expect(sent.ok).toBe(false);

    from.mockImplementation((table: string) => {
      if (table === "deals") {
        return chain({
          data: { id: "deal-1", status: "io_sent", docusign_envelope_id: "env-1" },
          error: null,
        });
      }
      return chain({ data: [], error: null });
    });
    const frozen = await setDealAdType("deal-1", "package");
    expect(frozen).toEqual({ ok: false, error: "The ad type cannot change after the IO is sent." });
  });

  it("writes package while the deal is still a draft", async () => {
    const updates: unknown[] = [];
    from.mockImplementation((table: string) => {
      if (table === "deals") {
        const builder = chain({
          data: { id: "deal-1", status: "planning", docusign_envelope_id: null },
          error: null,
        });
        builder.update = vi.fn((payload: unknown) => {
          updates.push(payload);
          return builder;
        });
        return builder;
      }
      return chain({ data: [{ sent_at: null, status: "draft" }], error: null });
    });
    const result = await setDealAdType("deal-1", "package");
    expect(result).toEqual({ ok: true });
    expect(updates).toEqual([{ ad_type: "package" }]);
  });
});
