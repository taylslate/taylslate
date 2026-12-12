import { tokens } from "@/lib/brand/tokens";

const radiusStyle = { borderRadius: tokens.radius };
const mutedText = "text-[var(--ts-ink-muted-on-paper)]";
const inkText = "text-[var(--ts-ink-on-paper)]";
const panelClass = "border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)]";
const sectionHead = `mb-3 text-xs font-medium uppercase tracking-wider ${mutedText}`;

export interface DealPaymentView {
  status: string | null;
  payment_method_type?: "card" | "us_bank_account" | null;
  charged_at?: string | null;
  settled_at?: string | null;
  returned_at?: string | null;
  io_line_item_id?: string | null;
  amount_charged_cents?: number | null;
  gross_amount_cents?: number | null;
}

function bankCopy(row: DealPaymentView, viewerRole: "brand" | "show"): string {
  if (row.returned_at) {
    return viewerRole === "brand"
      ? "Returned by your bank"
      : "Brand payment didn't clear. No payout yet.";
  }
  if (row.status === "failed") {
    return viewerRole === "brand"
      ? "Payment failed. Contact support to update your payment method."
      : "Brand payment didn't clear. No payout yet.";
  }
  if (row.status === "processing" || row.status === "pending") {
    return viewerRole === "brand"
      ? "Processing. Your bank payment clears in about 4 business days."
      : "Brand paid by bank transfer. Your payout goes out once it clears, about 4 business days.";
  }
  if (row.status === "succeeded" || row.status === "completed") {
    return viewerRole === "brand" ? "Paid" : "Cleared";
  }
  return viewerRole === "brand" ? "Pending" : "Brand payment didn't clear. No payout yet.";
}

function cardCopy(status: string | null): string {
  if (status === "succeeded" || status === "completed") return "Paid";
  if (status === "failed") return "Failed";
  if (status === "disputed") return "Disputed";
  if (status === "refunded") return "Refunded";
  return "Pending";
}

export function paymentStatusText(row: DealPaymentView, viewerRole: "brand" | "show"): string {
  if (row.payment_method_type === "us_bank_account") return bankCopy(row, viewerRole);
  return cardCopy(row.status);
}

export default function PaymentStatusList({
  payments,
  viewerRole,
}: {
  payments: DealPaymentView[];
  viewerRole: "brand" | "show";
}) {
  if (payments.length === 0) return null;
  return (
    <div className={`mt-6 p-5 ${panelClass}`} style={radiusStyle}>
      <h2 className={sectionHead}>Payments</h2>
      <ul className="space-y-2">
        {payments.map((row, index) => (
          <li key={row.io_line_item_id ?? row.charged_at ?? String(index)} className={`text-sm ${inkText}`}>
            {paymentStatusText(row, viewerRole)}
          </li>
        ))}
      </ul>
    </div>
  );
}
