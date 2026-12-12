"use client";

import { useState } from "react";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { tokens } from "@/lib/brand/tokens";
import { stripeHostedVerificationUrl } from "@/lib/payments/ach-schema";

const radiusStyle = { borderRadius: tokens.radius };
const mutedText = "text-[var(--ts-ink-muted-on-paper)]";
const accentText = "text-[var(--ts-accent-text)]";
const inkText = "text-[var(--ts-ink-on-paper)]";
const inkBtnClass =
  "inline-flex w-full items-center justify-center bg-[var(--ts-accent)] px-4 py-2.5 text-sm font-medium text-[var(--ts-accent-foreground)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

const MANDATE =
  "By clicking Accept, you authorize Taylslate to debit the bank account specified above for any amount owed for charges arising from your use of Taylslate's services and/or purchase of products from Taylslate, pursuant to Taylslate's website and terms, until this authorization is revoked. You may amend or cancel this authorization at any time by providing notice to Taylslate with 30 (thirty) days notice. If you use Taylslate's services or purchase additional products periodically pursuant to Taylslate's terms, you authorize Taylslate to debit your bank account periodically. Payments that fall outside of the regular debits authorized above will only be debited after your authorization is obtained.";

const SAVED = "Bank account saved. Stripe will confirm it on this deal shortly.";
const MICRO =
  "Stripe will send two small deposits to this account in 1-2 business days. Verify them here:";

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

interface Microdeposit {
  url: string | null;
}

export default function BankSetupPanel({
  dealId,
  payerName,
  payerEmail,
  cardFeePercentage,
  bankFeePercentage,
}: {
  dealId: string;
  payerName: string;
  payerEmail: string;
  cardFeePercentage: number;
  bankFeePercentage: number;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [mandateSecret, setMandateSecret] = useState<string | null>(null);
  const [stripe, setStripe] = useState<Stripe | null>(null);
  const [micro, setMicro] = useState<Microdeposit | null>(null);

  async function stripeClient(): Promise<Stripe | null> {
    if (stripe) return stripe;
    const cfg = await fetch("/api/stripe/config");
    const cfgData = await cfg.json();
    if (!cfg.ok || !cfgData.publishableKey) {
      throw new Error(cfgData.error ?? "Stripe is not configured.");
    }
    const loaded = await loadStripe(cfgData.publishableKey);
    setStripe(loaded);
    return loaded;
  }

  function showMicro(url: unknown) {
    setMicro({ url: stripeHostedVerificationUrl(url) });
    setMandateSecret(null);
  }

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/deals/${dealId}/setup-intent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: "us_bank_account" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not start bank setup.");
        return;
      }
      if (data.status === "already_saved") {
        setSaved(true);
        return;
      }
      if (data.status === "verify_microdeposits") {
        showMicro(data.hosted_verification_url);
        return;
      }
      if (typeof data.client_secret !== "string") {
        setError("Could not start bank setup.");
        return;
      }
      const client = await stripeClient();
      if (!client) {
        setError("Stripe is not configured.");
        return;
      }
      const collected = await client.collectBankAccountForSetup({
        clientSecret: data.client_secret,
        params: {
          payment_method_type: "us_bank_account",
          payment_method_data: {
            billing_details: { name: payerName, email: payerEmail },
          },
        },
      });
      if (collected.error) {
        setError(collected.error.message ?? "Couldn't link this bank account.");
        return;
      }
      const status = collected.setupIntent?.status;
      const next = collected.setupIntent?.next_action;
      if (status === "requires_action" && next?.type === "verify_with_microdeposits") {
        showMicro(next.verify_with_microdeposits?.hosted_verification_url);
        return;
      }
      if (status === "succeeded") {
        setSaved(true);
        return;
      }
      if (status === "requires_confirmation" || status === "requires_action") {
        setMandateSecret(data.client_secret);
        return;
      }
      setError("Couldn't link this bank account.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't link this bank account.");
    } finally {
      setBusy(false);
    }
  }

  async function acceptMandate() {
    if (!mandateSecret || !stripe) return;
    setBusy(true);
    setError(null);
    try {
      const confirmed = await stripe.confirmUsBankAccountSetup(mandateSecret);
      if (confirmed.error) {
        setError(confirmed.error.message ?? "Couldn't save this bank account.");
        return;
      }
      const status = confirmed.setupIntent?.status;
      const next = confirmed.setupIntent?.next_action;
      if (status === "requires_action" && next?.type === "verify_with_microdeposits") {
        showMicro(next.verify_with_microdeposits?.hosted_verification_url);
        return;
      }
      if (status === "succeeded") {
        setMandateSecret(null);
        setSaved(true);
        return;
      }
      setError("Couldn't save this bank account.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save this bank account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 border-t border-[var(--ts-hairline-on-paper)] pt-4">
      <p className={`text-xs ${mutedText}`}>
        Bank transfer: IO rate plus {pct(bankFeePercentage)} platform fee. Card: IO rate plus{" "}
        {pct(cardFeePercentage)}.
      </p>
      {!saved && !mandateSecret && !micro && (
        <button
          type="button"
          onClick={start}
          disabled={busy}
          className={`mt-3 text-sm ${mutedText} underline disabled:opacity-50`}
        >
          {busy ? "Linking bank account..." : "Pay by bank transfer instead"}
        </button>
      )}
      {mandateSecret && (
        <div className="mt-3 space-y-3">
          <p className={`text-xs leading-relaxed ${inkText}`}>{MANDATE}</p>
          <button
            type="button"
            onClick={acceptMandate}
            disabled={busy}
            className={inkBtnClass}
            style={radiusStyle}
          >
            {busy ? "Saving bank account..." : "Accept"}
          </button>
        </div>
      )}
      {saved && <p className={`mt-3 text-sm font-medium ${inkText}`}>{SAVED}</p>}
      {micro && (
        <p className={`mt-3 text-sm ${inkText}`}>
          {MICRO}
          {micro.url && (
            <>
              {" "}
              <a href={micro.url} target="_blank" rel="noopener noreferrer" className={accentText}>
                {micro.url}
              </a>
            </>
          )}
        </p>
      )}
      {error && <p className={`mt-2 text-sm ${accentText}`}>{error}</p>}
    </div>
  );
}
