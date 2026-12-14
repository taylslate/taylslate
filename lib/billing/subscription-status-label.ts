/**
 * Plain-English label for the billing header. Display only.
 * The profile column and the snapshot passed to the client stay raw.
 * An unknown value returns null so the screen never prints the code.
 */
const LABELS: Record<string, string> = {
  none: "No subscription",
  active: "Active",
  trialing: "Trial",
  past_due: "Payment past due",
  canceled: "Canceled",
  incomplete: "Incomplete",
};

export function subscriptionStatusLabel(status: string | null | undefined): string | null {
  if (!status) return null;
  return LABELS[status] ?? null;
}
