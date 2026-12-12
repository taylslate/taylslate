// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Wave12Deal } from "@/lib/data/types";

const stripe = vi.hoisted(() => ({
  collectBankAccountForSetup: vi.fn(),
  confirmUsBankAccountSetup: vi.fn(),
}));

vi.mock("@stripe/stripe-js", () => ({
  loadStripe: vi.fn(async () => stripe),
}));

import BankSetupPanel from "./BankSetupPanel";
import Wave12DealClient from "./Wave12DealClient";

const deal: Wave12Deal = {
  id: "deal_12345678",
  outreach_id: "out_1",
  brand_profile_id: "bp_1",
  show_profile_id: "sp_1",
  status: "brand_signed",
  agreed_cpm: 30,
  agreed_episode_count: 3,
  agreed_placement: "mid-roll",
  agreed_flight_start: "2026-08-20",
  agreed_flight_end: "2026-09-20",
  brand_signed_at: "2026-08-12T12:00:00Z",
  payment_method_id: null,
  promo_code: null,
  created_at: "2026-08-12T00:00:00Z",
  updated_at: "2026-08-12T00:00:00Z",
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@stripe/react-stripe-js", () => ({
  Elements: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardElement: () => <div data-testid="card-element" />,
  useElements: () => ({ getElement: vi.fn() }),
  useStripe: () => ({ confirmCardSetup: vi.fn() }),
}));

function stubFetch(setup: Record<string, unknown>) {
  const fetchMock = vi.fn(async (url: string) => {
    if (String(url).includes("/api/stripe/config")) {
      return { ok: true, json: async () => ({ publishableKey: "pk_test_x" }) };
    }
    return { ok: true, json: async () => setup };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function panel() {
  return render(
    <BankSetupPanel
      dealId="deal_1"
      payerName="Acme"
      payerEmail="brand@example.com"
      cardFeePercentage={0.1}
      bankFeePercentage={0.07}
    />
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("BankSetupPanel", () => {
  it("shows the fee line and the bank button", () => {
    panel();
    expect(
      screen.getByText("Bank transfer: IO rate plus 7% platform fee. Card: IO rate plus 10%.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pay by bank transfer instead" })).toBeInTheDocument();
  });

  it("shows the mandate before confirming, then the saved line", async () => {
    const fetchMock = stubFetch({ status: "requires_payment_method", client_secret: "seti_secret" });
    stripe.collectBankAccountForSetup.mockResolvedValueOnce({
      setupIntent: { status: "requires_confirmation" },
    });
    stripe.confirmUsBankAccountSetup.mockResolvedValueOnce({
      setupIntent: { status: "succeeded" },
    });
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Pay by bank transfer instead" }));
    expect(await screen.findByText(/authorize Taylslate to debit the bank account/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/deals/deal_1/setup-intent",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ method: "us_bank_account" }),
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(
      await screen.findByText("Bank account saved. Stripe will confirm it on this deal shortly.")
    ).toBeInTheDocument();
    expect(stripe.confirmUsBankAccountSetup).toHaveBeenCalledWith("seti_secret");
  });

  it("shows the microdeposit link only when the host is stripe.com", async () => {
    stubFetch({
      status: "verify_microdeposits",
      hosted_verification_url: "https://verify.stripe.com/microdeposits/abc",
    });
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Pay by bank transfer instead" }));
    expect(await screen.findByText(/two small deposits/i)).toBeInTheDocument();
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "https://verify.stripe.com/microdeposits/abc");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows the Stripe error in the accent text", async () => {
    stubFetch({ status: "requires_payment_method", client_secret: "seti_secret" });
    stripe.collectBankAccountForSetup.mockResolvedValueOnce({
      error: { message: "Verification failed." },
    });
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Pay by bank transfer instead" }));
    const message = await screen.findByText("Verification failed.");
    expect(message.className).toContain("text-[var(--ts-accent-text)]");
  });
});

describe("Wave12DealClient bank saved state", () => {
  it("says the bank is on file and does not offer a switch", () => {
    render(
      <Wave12DealClient
        deal={{ ...deal, payment_method_id: "pm_bank", payment_method_type: "us_bank_account" }}
        showName="The Daily Build"
        brandName="Acme"
        viewerRole="brand"
      />
    );
    expect(screen.getByText("Bank account on file saved")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pay by bank transfer instead" })).not.toBeInTheDocument();
  });

  it("hides the bank option when bank setup is unavailable", () => {
    render(
      <Wave12DealClient
        deal={deal}
        showName="The Daily Build"
        brandName="Acme"
        viewerRole="brand"
        bankAvailable={false}
      />
    );
    expect(screen.getByText("Payment method")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pay by bank transfer instead" })).not.toBeInTheDocument();
  });
});
