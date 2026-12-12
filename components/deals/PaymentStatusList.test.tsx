// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import PaymentStatusList, { paymentStatusText, type DealPaymentView } from "./PaymentStatusList";

afterEach(() => cleanup());

const bank = (overrides: Partial<DealPaymentView>): DealPaymentView => ({
  status: "processing",
  payment_method_type: "us_bank_account",
  ...overrides,
});

describe("PaymentStatusList", () => {
  it("renders nothing when the deal has no payments", () => {
    const { container } = render(<PaymentStatusList payments={[]} viewerRole="brand" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("uses the bank sentences for the brand and the host", () => {
    expect(paymentStatusText(bank({ status: "processing" }), "brand")).toBe(
      "Processing. Your bank payment clears in about 4 business days."
    );
    expect(paymentStatusText(bank({ status: "succeeded" }), "brand")).toBe("Paid");
    expect(paymentStatusText(bank({ status: "failed", returned_at: null }), "brand")).toBe(
      "Payment failed. Contact support to update your payment method."
    );
    expect(paymentStatusText(bank({ status: "failed", returned_at: "2026-12-12T00:00:00Z" }), "brand")).toBe(
      "Returned by your bank"
    );
    expect(paymentStatusText(bank({ status: "processing" }), "show")).toBe(
      "Brand paid by bank transfer. Your payout goes out once it clears, about 4 business days."
    );
    expect(paymentStatusText(bank({ status: "succeeded" }), "show")).toBe("Cleared");
    expect(paymentStatusText(bank({ status: "failed" }), "show")).toBe(
      "Brand payment didn't clear. No payout yet."
    );
    const host = paymentStatusText(bank({ status: "processing" }), "show");
    expect(host).not.toMatch(/platform fee|mandate|last4|@/i);
  });

  it("uses plain card words", () => {
    expect(paymentStatusText({ status: "succeeded", payment_method_type: "card" }, "brand")).toBe("Paid");
    expect(paymentStatusText({ status: "pending", payment_method_type: "card" }, "show")).toBe("Pending");
    expect(paymentStatusText({ status: "failed", payment_method_type: null }, "brand")).toBe("Failed");
    render(
      <PaymentStatusList
        viewerRole="brand"
        payments={[{ status: "succeeded", payment_method_type: "card", io_line_item_id: "li_1" }]}
      />
    );
    expect(screen.getByText("Paid")).toBeInTheDocument();
  });
});
