"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import OnboardingShell from "../onboarding-shell";
import { profilePatchFromLookup } from "@/lib/shows/profile-podscan";

function looksLikeUrl(v: string): boolean {
  const trimmed = v.trim();
  if (trimmed.length === 0) return false;
  try {
    const url = trimmed.startsWith("http") ? trimmed : `https://${trimmed}`;
    new URL(url);
    return /\.[a-z]{2,}/i.test(url);
  } catch {
    return false;
  }
}

function normalize(v: string): string {
  const t = v.trim();
  if (!t) return "";
  return t.startsWith("http") ? t : `https://${t}`;
}

interface Looked {
  /** Display of the URL lookup. The save below does not send this field. */
  podscan_id?: string | null;
  show_name: string;
  show_description: string | null;
  show_image_url: string | null;
  show_categories: string[];
  episode_count: number | null;
  audience_size: number | null;
}

export default function WelcomeForm({ initialValue }: { initialValue: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = looksLikeUrl(value);

  const handleGetStarted = async () => {
    if (!valid || submitting) return;
    setError(null);
    setSubmitting(true);

    const normalizedUrl = normalize(value);

    // 1. Save the feed URL immediately so resume works if the next step crashes.
    const putRes = await fetch("/api/show-profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feed_url: normalizedUrl }),
    });
    if (!putRes.ok) {
      setError("Couldn't save your feed URL — try again.");
      setSubmitting(false);
      return;
    }

    // 2. Fire off the Podscan lookup. Failure here is non-fatal — the user
    //    lands on the confirm step and fills things in manually.
    try {
      const lookup = await fetch("/api/show-profile/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: normalizedUrl }),
      });
      if (lookup.ok) {
        const data = (await lookup.json()) as { found: boolean; podcast?: Looked };
        if (data.found && data.podcast) {
          // Show details from the URL lookup. The Podscan id stays on the
          // lookup response as a display label and is left out of this save.
          await fetch("/api/show-profile", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(profilePatchFromLookup(data.podcast)),
          });
        }
      }
    } catch {
      // swallow — confirm step handles missing data
    }

    router.push("/onboarding/show/confirm");
  };

  return (
    <OnboardingShell
      slug="welcome"
      title="Let's get your show set up."
      subtitle="Takes 3 minutes. This helps brands find you and helps us match you with the right advertisers."
      continueLabel={submitting ? "Looking up your show…" : "Get started"}
      hideBack
      onContinue={async () => {
        await handleGetStarted();
        return false; // we own the navigation
      }}
      continueDisabled={!valid || submitting}
    >
      <div className="mb-6 space-y-4 rounded-[var(--ts-radius)] border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] p-6">
        <Bullet num={1} title="Drop in your RSS or Apple Podcasts link" body="You confirm the show name, categories, and audience yourself." />
        <Bullet num={2} title="Confirm what we found" body="Show name, image, categories, audience — edit anything that's off." />
        <Bullet num={3} title="A few quick questions" body="How often you publish, what ad formats you offer, and what you want to avoid." />
        <Bullet num={4} title="Ready for deals" body="Your profile goes live. Brands can match with you and we generate IOs and invoices automatically." />
      </div>

      <label className="mb-2 block text-sm font-medium text-[var(--ts-ink-on-paper)]">
        Your RSS feed or Apple Podcasts link
      </label>
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        autoFocus
        placeholder="feeds.yourshow.com/rss"
        disabled={submitting}
        className="w-full rounded-[var(--ts-radius)] border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] px-4 py-3 text-sm text-[var(--ts-ink-on-paper)] placeholder:text-[var(--ts-ink-muted-on-paper)] focus:border-[var(--ts-accent)] focus:outline-none disabled:opacity-60"
      />
      <p className="mt-2 text-xs text-[var(--ts-ink-muted-on-paper)]">
        You add the show name, categories, and audience on the next steps.
      </p>
      {error && (
        <p className="mt-2 text-xs text-[var(--ts-accent-text)]">{error}</p>
      )}
    </OnboardingShell>
  );
}

function Bullet({ num, title, body }: { num: number; title: string; body: string }) {
  return (
    <div className="flex gap-4">
      <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-[var(--ts-radius)] border border-[var(--ts-gold)] text-xs font-bold text-[var(--ts-accent-text)]">
        {num}
      </div>
      <div>
        <div className="font-semibold text-[var(--ts-ink-on-paper)]">{title}</div>
        <div className="text-sm text-[var(--ts-ink-muted-on-paper)]">{body}</div>
      </div>
    </div>
  );
}
