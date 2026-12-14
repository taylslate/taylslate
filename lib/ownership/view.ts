// Pure view of the caller's ownership proofs. The settings page is a
// server component and calls this directly, so the helper stays here.

export interface OwnershipProofInput {
  method: string | null;
  status: string;
  target: string | null;
  code_expires_at: string | null;
  created_at: string;
  decision_note?: string | null;
  decided_at?: string | null;
}

export interface OwnershipView {
  kind: "not_started" | "pending" | "verified" | "review" | "expired" | "rejected";
  feedUrl: string | null;
  youtubeAvailable: boolean;
  target: string | null;
  medium: "podcast" | "youtube" | null;
  pendingLabel: string;
  verifiedLabel: string;
  loadError?: boolean;
  decisionNote?: string | null;
  manual?: boolean;
  payoutWaiting?: boolean;
}

function mediumOf(method: string | null): "podcast" | "youtube" | null {
  if (method === "rss_code") return "podcast";
  if (method === "youtube_code") return "youtube";
  return null;
}

export function ownershipView(input: {
  proofs: OwnershipProofInput[];
  feedUrl: string | null;
  youtubeAvailable: boolean;
  pendingLabel: string;
  verifiedLabel: string;
  now?: Date;
}): OwnershipView {
  const now = input.now ?? new Date();
  const feedUrl = input.feedUrl?.trim() ? input.feedUrl.trim() : null;
  const manual = !input.proofs.some((row) => row.status === "verified" || row.status === "contested");
  const base = {
    feedUrl,
    youtubeAvailable: input.youtubeAvailable,
    target: null as string | null,
    medium: null as "podcast" | "youtube" | null,
    pendingLabel: input.pendingLabel,
    verifiedLabel: input.verifiedLabel,
    manual,
  };
  const proofs = [...input.proofs]
    .filter((row) => row.target)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  if (proofs.length === 0) return { ...base, kind: "not_started" };
  const target = proofs[0].target;
  const group = proofs.filter((row) => row.target === target);
  const medium = mediumOf(group.find((row) => row.method)?.method ?? null);
  const livePending = group.some((row) => {
    if (row.status !== "pending") return false;
    if (!row.code_expires_at) return true;
    return new Date(row.code_expires_at).getTime() > now.getTime();
  });
  if (livePending) return { ...base, kind: "pending", target, medium };
  if (group.some((row) => row.status === "contested")) {
    return { ...base, kind: "review", target, medium };
  }
  if (group.some((row) => row.status === "verified")) {
    return { ...base, kind: "verified", target, medium };
  }
  const rejected = group.find((row) => row.status === "rejected");
  if (rejected) {
    const decisionNote = typeof rejected.decision_note === "string" ? rejected.decision_note : null;
    return { ...base, kind: "rejected", target, medium, decisionNote };
  }
  if (group.some((row) => row.status === "expired" || row.status === "pending")) {
    return { ...base, kind: "expired" };
  }
  return { ...base, kind: "not_started" };
}
