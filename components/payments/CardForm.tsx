"use client";

import { useState, useEffect } from "react";
import { loadStripe, Stripe } from "@stripe/stripe-js";
import { Elements, CardElement, useStripe, useElements } from "@stripe/react-stripe-js";
import { stripeFieldHex } from "@/lib/brand/tokens";
import { field, inkText, mutedText, panel, primaryButton, radiusStyle } from "@/lib/brand/ui";

const accentText = "text-[var(--ts-accent-text)]";
const paymentPanel = `mb-6 p-5 ${panel}`;
const saveButton = `${primaryButton} px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50`;

interface PaymentMethod {
  id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
}

function CardIcon({ brand }: { brand: string }) {
  const label = brand.charAt(0).toUpperCase() + brand.slice(1);
  return (
    <span
      className="inline-block bg-[var(--ts-band-brands)] px-2 py-0.5 text-xs font-medium text-[var(--ts-ink-on-paper)]"
      style={radiusStyle}
    >
      {label}
    </span>
  );
}

function AddCardForm({ clientSecret, onSuccess }: { clientSecret: string; onSuccess: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [address, setAddress] = useState({
    line1: "",
    line2: "",
    city: "",
    state: "",
    postal_code: "",
    country: "US",
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;

    setSaving(true);
    setError(null);

    const cardElement = elements.getElement(CardElement);
    if (!cardElement) {
      setSaving(false);
      return;
    }

    const { error: confirmError } = await stripe.confirmCardSetup(clientSecret, {
      payment_method: {
        card: cardElement,
        billing_details: {
          address: {
            line1: address.line1,
            line2: address.line2 || undefined,
            city: address.city,
            state: address.state,
            postal_code: address.postal_code,
            country: address.country,
          },
        },
      },
    });

    if (confirmError) {
      setError(confirmError.message || "Failed to save card");
      setSaving(false);
      return;
    }

    const addressRes = await fetch("/api/billing/address", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ billingAddress: address }),
    });
    if (!addressRes.ok) {
      const data = (await addressRes.json()) as { error?: string };
      setError(data.error || "Card saved. Add a complete billing address for subscription tax.");
      setSaving(false);
      onSuccess();
      return;
    }
    onSuccess();
  }

  return (
    <form onSubmit={handleSubmit} className="mt-4 space-y-4">
      <div className={`p-3 ${panel}`} style={radiusStyle}>
        <CardElement
          options={{
            style: {
              base: {
                fontSize: "14px",
                // Cross-origin iframe. stripeFieldHex is --ts-ink-on-paper
                // and --ts-ink-muted-on-paper.
                color: stripeFieldHex.text,
                "::placeholder": { color: stripeFieldHex.placeholder },
              },
            },
          }}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input
          className={`${field} sm:col-span-2`}
          style={radiusStyle}
          placeholder="Street"
          value={address.line1}
          onChange={(e) => setAddress((prev) => ({ ...prev, line1: e.target.value }))}
          autoComplete="address-line1"
        />
        <input
          className={`${field} sm:col-span-2`}
          style={radiusStyle}
          placeholder="Apt, suite (optional)"
          value={address.line2}
          onChange={(e) => setAddress((prev) => ({ ...prev, line2: e.target.value }))}
          autoComplete="address-line2"
        />
        <input
          className={field}
          style={radiusStyle}
          placeholder="City"
          value={address.city}
          onChange={(e) => setAddress((prev) => ({ ...prev, city: e.target.value }))}
          autoComplete="address-level2"
        />
        <input
          className={field}
          style={radiusStyle}
          placeholder="State"
          value={address.state}
          onChange={(e) => setAddress((prev) => ({ ...prev, state: e.target.value }))}
          autoComplete="address-level1"
        />
        <input
          className={field}
          style={radiusStyle}
          placeholder="ZIP"
          value={address.postal_code}
          onChange={(e) => setAddress((prev) => ({ ...prev, postal_code: e.target.value }))}
          autoComplete="postal-code"
        />
        <input
          className={field}
          style={radiusStyle}
          placeholder="Country"
          value={address.country}
          onChange={(e) => setAddress((prev) => ({ ...prev, country: e.target.value }))}
          autoComplete="country"
        />
      </div>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={!stripe || saving}
          className={saveButton}
          style={radiusStyle}
        >
          {saving ? "Saving..." : "Save Card"}
        </button>
      </div>
      {error && <p className={`text-sm ${accentText}`}>{error}</p>}
    </form>
  );
}

export default function CardForm() {
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [stripeInstance, setStripeInstance] = useState<Promise<Stripe | null> | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchPaymentMethods();
  }, []);

  async function fetchPaymentMethods() {
    try {
      const res = await fetch("/api/stripe/payment-method/list");
      if (!res.ok) throw new Error("Failed to load payment methods");
      const data = await res.json();
      setPaymentMethods(data.paymentMethods || []);
    } catch {
      setPaymentMethods([]);
    } finally {
      setLoading(false);
    }
  }

  async function handleAddCard() {
    setError(null);
    try {
      // Fetch the publishable key from the server at runtime
      // (NEXT_PUBLIC_* vars can be empty if not set at build time)
      if (!stripeInstance) {
        const configRes = await fetch("/api/stripe/config");
        if (!configRes.ok) throw new Error("Stripe is not configured");
        const { publishableKey } = await configRes.json();
        setStripeInstance(loadStripe(publishableKey));
      }

      const res = await fetch("/api/stripe/payment-method/setup-intent", { method: "POST" });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to create setup intent");
      }
      const { clientSecret: secret } = await res.json();
      setClientSecret(secret);
      setShowAddForm(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    }
  }

  async function handleRemove(id: string) {
    setRemovingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/stripe/payment-method/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to remove payment method");
      setPaymentMethods((prev) => prev.filter((pm) => pm.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setRemovingId(null);
    }
  }

  function handleAddSuccess() {
    setShowAddForm(false);
    setClientSecret(null);
    fetchPaymentMethods();
  }

  if (loading) {
    return (
      <div className={paymentPanel} style={radiusStyle}>
        <h2 className={`mb-4 font-semibold ${inkText}`}>Payment Methods</h2>
        <p className={`text-sm ${mutedText}`}>Loading payment methods...</p>
      </div>
    );
  }

  return (
    <div className={paymentPanel} style={radiusStyle}>
      <h2 className={`mb-4 font-semibold ${inkText}`}>Payment Methods</h2>

      {paymentMethods.length > 0 ? (
        <div className="mb-4 space-y-3">
          {paymentMethods.map((pm) => (
            <div
              key={pm.id}
              className="flex items-center justify-between border border-[var(--ts-hairline-on-paper)] p-3"
              style={radiusStyle}
            >
              <div className="flex items-center gap-3">
                <CardIcon brand={pm.brand} />
                <span className={`text-sm ${inkText}`}>
                  ****{pm.last4}
                </span>
                <span className={`text-sm ${mutedText}`}>
                  {String(pm.exp_month).padStart(2, "0")}/{pm.exp_year}
                </span>
              </div>
              <button
                onClick={() => handleRemove(pm.id)}
                disabled={removingId === pm.id}
                className={`text-sm ${mutedText} hover:text-[var(--ts-accent-text)] disabled:opacity-50`}
              >
                {removingId === pm.id ? "Removing..." : "Remove"}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className={`mb-4 text-sm ${mutedText}`}>No payment methods on file.</p>
      )}

      {showAddForm && clientSecret && stripeInstance ? (
        <Elements stripe={stripeInstance} options={{ clientSecret }}>
          <AddCardForm clientSecret={clientSecret} onSuccess={handleAddSuccess} />
        </Elements>
      ) : (
        <button
          onClick={handleAddCard}
          className={saveButton}
          style={radiusStyle}
        >
          Add Payment Method
        </button>
      )}

      {error && <p className={`mt-3 text-sm ${accentText}`}>{error}</p>}
    </div>
  );
}
