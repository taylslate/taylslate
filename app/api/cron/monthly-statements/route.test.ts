import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { profile_id: string; period: string; result: string; sent_at: string | null };

const { rows, sendEmail, getAuthEmail, buildMonthlyStatement, statementRecipientIds, isCronAuthorized } =
  vi.hoisted(() => ({
    rows: [] as Row[],
    sendEmail: vi.fn(),
    getAuthEmail: vi.fn(),
    buildMonthlyStatement: vi.fn(),
    statementRecipientIds: vi.fn(),
    isCronAuthorized: vi.fn(),
  }));

vi.mock("@/lib/security/cron-auth", () => ({
  isCronAuthorized: (...args: unknown[]) => isCronAuthorized(...args),
}));
vi.mock("@/lib/auth/auth-email", () => ({
  getAuthEmail: (...args: unknown[]) => getAuthEmail(...args),
}));
vi.mock("@/lib/email/send", () => ({
  sendEmail: (...args: unknown[]) => sendEmail(...args),
}));
vi.mock("@/lib/statements/monthly", () => ({
  buildMonthlyStatement: (...args: unknown[]) => buildMonthlyStatement(...args),
  statementRecipientIds: (...args: unknown[]) => statementRecipientIds(...args),
  previousUtcMonth: () => "2026-03",
}));
vi.mock("@/lib/email/templates/monthly-statement", () => ({
  renderMonthlyStatementEmail: () => ({
    subject: "Your Taylslate statement for March 2026",
    html: "<p>2 verified reads</p><a href=\"https://www.taylslate.com/statements?month=2026-03\">link</a>",
    text: "2 verified reads https://www.taylslate.com/statements?month=2026-03",
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from: () => {
      const filters: Array<(row: Row) => boolean> = [];
      let payload: Partial<Row> | null = null;
      let op: "update" | "insert" | null = null;
      const builder = {
        update: (next: Partial<Row>) => {
          op = "update";
          payload = next;
          return builder;
        },
        insert: (next: Row) => {
          op = "insert";
          payload = next;
          return builder;
        },
        eq: (column: keyof Row, value: string) => {
          filters.push((row) => row[column] === value);
          return builder;
        },
        select: () => builder,
        then: (resolve: (value: { data: Row[] | null; error: { code?: string } | null }) => unknown) => {
          const matched = rows.filter((row) => filters.every((keep) => keep(row)));
          if (op === "insert" && payload) {
            const exists = rows.some(
              (row) => row.profile_id === payload?.profile_id && row.period === payload?.period
            );
            if (exists) return Promise.resolve({ data: null, error: { code: "23505" } }).then(resolve);
            const row = { sent_at: null, ...payload } as Row;
            rows.push(row);
            return Promise.resolve({ data: [row], error: null }).then(resolve);
          }
          if (op === "update" && payload) {
            for (const row of matched) Object.assign(row, payload);
            return Promise.resolve({ data: matched, error: null }).then(resolve);
          }
          return Promise.resolve({ data: matched, error: null }).then(resolve);
        },
      };
      return builder;
    },
  },
}));

import { GET } from "./route";

const statement = {
  emailsStopped: false,
  readCount: 2,
  month: "2026-03",
  monthLabel: "March 2026",
  deals: [],
  reads: [],
  totalChargedCents: 100,
  footer: "not an invoice",
};

describe("GET /api/cron/monthly-statements", () => {
  beforeEach(() => {
    rows.length = 0;
    vi.clearAllMocks();
    isCronAuthorized.mockReturnValue(true);
    statementRecipientIds.mockResolvedValue(["brand-a"]);
    buildMonthlyStatement.mockResolvedValue(statement);
    getAuthEmail.mockResolvedValue("brand-a@example.test");
    sendEmail.mockResolvedValue({ ok: true });
  });

  it("returns 401 without the bearer secret", async () => {
    isCronAuthorized.mockReturnValueOnce(false);
    const res = await GET(new Request("http://x/api/cron/monthly-statements") as never);
    expect(res.status).toBe(401);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends once, retries a failure, then skips the next run", async () => {
    sendEmail.mockResolvedValueOnce({ ok: false, reason: "send_failed" });
    const failed = await GET(new Request("http://x/api/cron/monthly-statements") as never);
    expect(failed.status).toBe(200);
    expect(rows[0].result).toBe("failed");

    const retried = await GET(new Request("http://x/api/cron/monthly-statements") as never);
    expect(retried.status).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(rows[0].result).toBe("sent");
    const sentTo = sendEmail.mock.calls[1][0];
    expect(sentTo.recipientProfileId).toBe("brand-a");
    expect(sentTo.text).toContain("/statements?month=2026-03");
    expect(sentTo.text).not.toMatch(/guaranteed_downloads|actual_downloads|audience/i);

    const again = await GET(new Request("http://x/api/cron/monthly-statements") as never);
    expect(again.status).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(await again.json()).toMatchObject({ skipped: 1, sent: 0 });
  });

  it("skips opted-out and zero-read brands without a ledger row", async () => {
    buildMonthlyStatement.mockImplementation(async ({ userId }: { userId: string }) => {
      if (userId === "brand-a") return { ...statement, emailsStopped: true };
      return { ...statement, readCount: 0, emailsStopped: false };
    });
    statementRecipientIds.mockResolvedValue(["brand-a", "brand-b"]);
    const res = await GET(new Request("http://x/api/cron/monthly-statements") as never);
    expect(res.status).toBe(200);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });
});
