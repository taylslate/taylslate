"use client";

import { useEffect, useState } from "react";
import { parseHttpsUrl } from "@/lib/shows/social-links";

interface ProofLine {
  id: string;
  show_surface_id: string | null;
  delivery_proof_url: string | null;
  delivery_proof_submitted_at: string | null;
  handle: string | null;
  profile_url: string | null;
}

interface ProofPayload {
  can_submit: boolean;
  lines: ProofLine[];
}

interface ProofEntry {
  data: ProofPayload | null;
  error: boolean;
}

const cache = new Map<string, ProofEntry>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Map<string, Set<() => void>>();

function emit(dealId: string) {
  for (const listener of listeners.get(dealId) ?? []) listener();
}

function loadProof(dealId: string) {
  if (cache.has(dealId) || inflight.has(dealId)) return;
  const pending = fetch(`/api/deals/${dealId}/delivery-proof`)
    .then(async (res) => {
      if (!res.ok) {
        cache.set(dealId, { data: null, error: true });
        return;
      }
      const data = (await res.json()) as ProofPayload;
      cache.set(dealId, { data, error: false });
    })
    .catch(() => {
      cache.set(dealId, { data: null, error: true });
    })
    .finally(() => {
      inflight.delete(dealId);
      emit(dealId);
    });
  inflight.set(dealId, pending);
}

function useDealDeliveryProof(dealId: string): ProofEntry | null {
  const [, setTick] = useState(0);
  useEffect(() => {
    const set = listeners.get(dealId) ?? new Set<() => void>();
    const bump = () => setTick((n) => n + 1);
    set.add(bump);
    listeners.set(dealId, set);
    loadProof(dealId);
    return () => {
      set.delete(bump);
      if (set.size === 0) {
        listeners.delete(dealId);
        cache.delete(dealId);
      }
    };
  }, [dealId]);
  return cache.get(dealId) ?? null;
}

function submittedLabel(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString();
}

function saveError(status: number): string {
  if (status === 400) return "Use a full https link to the post.";
  if (status === 409) return "Proof can be added after both sides sign.";
  if (status === 429) return "Too many requests. Try again later.";
  return "Could not save the proof link.";
}

export default function DeliveryProof({
  dealId,
  lineItemId,
}: {
  dealId: string;
  lineItemId: string;
}) {
  const entry = useDealDeliveryProof(dealId);
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const line = entry?.data?.lines.find((row) => row.id === lineItemId) ?? null;

  if (!entry || entry.error || !entry.data || !line) return null;

  const profile = line.profile_url ? parseHttpsUrl(line.profile_url) : null;
  const proof = line.delivery_proof_url ? parseHttpsUrl(line.delivery_proof_url) : null;
  const submitted = submittedLabel(line.delivery_proof_submitted_at);
  const canSubmit = entry.data.can_submit;
  const hint = url.trim() !== "" && parseHttpsUrl(url) == null ? "Use a full https link." : null;

  const save = async () => {
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/deals/${dealId}/delivery-proof`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ line_item_id: lineItemId, url }),
      });
      if (!res.ok) {
        setFormError(saveError(res.status));
        return;
      }
      const body = (await res.json()) as {
        delivery_proof_url?: string | null;
        delivery_proof_submitted_at?: string | null;
      };
      const current = cache.get(dealId);
      if (current?.data) {
        current.data = {
          ...current.data,
          lines: current.data.lines.map((row) =>
            row.id === lineItemId
              ? {
                  ...row,
                  delivery_proof_url: body.delivery_proof_url ?? null,
                  delivery_proof_submitted_at: body.delivery_proof_submitted_at ?? null,
                }
              : row
          ),
        };
        emit(dealId);
      }
      setUrl("");
    } catch {
      setFormError("Could not save the proof link.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-testid="delivery-proof" className="basis-full text-xs text-[var(--ts-ink-on-paper)]">
      {line.handle ? (
        <span className="text-[var(--ts-ink-muted-on-paper)]">{line.handle}</span>
      ) : null}
      {profile ? (
        <a
          href={profile}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="ml-2 text-[var(--ts-ink-on-paper)]"
        >
          {profile}
        </a>
      ) : null}
      {canSubmit ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://"
            aria-label="Proof link"
            className="min-w-0 flex-1 border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] px-3 py-2 text-sm text-[var(--ts-ink-on-paper)]"
          />
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="bg-[var(--ts-accent)] px-3 py-2 text-sm font-medium text-[var(--ts-accent-foreground)] disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save proof link"}
          </button>
        </div>
      ) : null}
      {hint ? <p className="mt-1 text-[var(--ts-ink-muted-on-paper)]">{hint}</p> : null}
      {formError ? (
        <p className="mt-1 text-[var(--ts-ink-muted-on-paper)]" role="alert">
          {formError}
        </p>
      ) : null}
      {proof ? (
        <p className="mt-1">
          <a href={proof} target="_blank" rel="noopener noreferrer nofollow">
            {canSubmit ? proof : "Proof of delivery"}
          </a>
          {submitted ? (
            <span className="text-[var(--ts-ink-muted-on-paper)]"> {submitted}</span>
          ) : null}
        </p>
      ) : canSubmit ? null : (
        <p className="mt-1 text-[var(--ts-ink-muted-on-paper)]">No proof link yet.</p>
      )}
    </div>
  );
}
