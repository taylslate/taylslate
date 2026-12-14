import { PLANS } from "@/lib/billing/plans";
import { subscriptionStatusLabel } from "@/lib/billing/subscription-status-label";
import { inkText, mutedText, panel, radiusStyle } from "@/lib/brand/ui";
import BillingClient, { type BillingProfileSnapshot } from "./billing-client";

const kickerClass =
  "text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--ts-accent-text)]";

export default function BillingSettingsView({
  snapshot,
}: {
  snapshot: BillingProfileSnapshot;
}) {
  const planRecord = PLANS[snapshot.plan];
  const formatUsd = (cents: number) =>
    `$${(cents / 100).toLocaleString(undefined, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })}`;
  const formatPct = (pct: number) => `${(pct * 100).toFixed(0)}%`;
  const statusLabel = subscriptionStatusLabel(snapshot.subscriptionStatus);

  return (
    <div className="max-w-2xl p-4 sm:p-8">
      <p className={kickerClass}>For brands</p>
      <h1 className={`mt-2 text-2xl font-semibold tracking-tight ${inkText}`}>
        Billing
      </h1>
      <p className={`mb-8 mt-1 text-sm ${mutedText}`}>
        Your plan, card fee, and how many campaigns can be active at once.
      </p>

      <div className={`mb-6 p-5 ${panel}`} style={radiusStyle}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className={`font-semibold ${inkText}`}>
              Current plan
            </h2>
            <p className={`mt-0.5 text-sm ${mutedText}`}>
              {planRecord.public ? planRecord.label : "Legacy plan"}
              {` — ${formatUsd(planRecord.monthlyBaseCents)}/mo`}
            </p>
          </div>
          {statusLabel ? (
            <span className={`text-xs font-medium ${mutedText}`}>
              {statusLabel}
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div>
            <div className={`text-xs uppercase tracking-wide ${mutedText}`}>
              Card fee
            </div>
            <div className={`mt-1 font-semibold ${inkText}`}>
              {formatPct(snapshot.platformFeePercentage)}
            </div>
            <p className={`mt-1 text-xs ${mutedText}`}>on top of the show rate</p>
          </div>
          <div>
            <div className={`text-xs uppercase tracking-wide ${mutedText}`}>
              Active campaigns
            </div>
            <div className={`mt-1 font-semibold ${inkText}`}>
              {planRecord.concurrentCampaignCap ?? "Unlimited"}
            </div>
          </div>
        </div>
        {planRecord.public && (
          <p className={`mt-4 text-xs ${mutedText}`}>
            Pay by bank transfer: {formatPct(planRecord.bankFeePercentage)}
          </p>
        )}
      </div>

      <BillingClient initial={snapshot} />
    </div>
  );
}
