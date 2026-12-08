// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import StatementsPage from "./page";
import { STATEMENT_FOOTER } from "@/lib/statements/monthly";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Statements page", () => {
  it("shows the empty state and the not-an-invoice footer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            statement: {
              month: "2026-12",
              monthLabel: "December 2026",
              reads: [],
              deals: [],
              readCount: 0,
              totalChargedCents: 0,
              footer: STATEMENT_FOOTER,
              emailsStopped: false,
            },
          }),
          { status: 200 }
        )
      )
    );
    render(<StatementsPage />);
    expect(await screen.findByText("No verified reads were charged in this month.")).toBeTruthy();
    expect(screen.getByText("Months are in UTC.")).toBeTruthy();
    expect(screen.getByText(STATEMENT_FOOTER)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop these monthly emails" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /charge|send invoice/i })).toBeNull();
  });
});
