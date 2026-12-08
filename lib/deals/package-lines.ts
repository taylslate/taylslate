// Pure package split. N flat-rate lines, leftover cents on the last line.
// The package price is the IO gross. The platform fee is added per line
// later, by the unchanged charge. 104 reads is a chosen cap.

import { cadenceDays } from "@/lib/io/cadence-days";

export const NO_VERIFIED_OWNER =
  "This show has no verified owner on Taylslate yet, so it can't sign in DocuSign. Send the IO by email instead.";

export const PACKAGE_READ_CAP = 104;
export const PACKAGE_MIN_LINE_CENTS = 50;

/**
 * Post dates the legacy IO generator writes: start plus i times the cadence.
 * Does not squeeze the last date back into the flight. Package drafts and
 * the package DocuSign document both use this so an unedited draft is not
 * treated as a brand edit.
 */
export function cadenceSpacedPostDates(
  startIso: string,
  count: number,
  cadence: string | null | undefined
): string[] {
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime()) || count <= 0) return [];
  const spacing = cadenceDays(cadence);
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    const postDate = new Date(start);
    postDate.setUTCDate(postDate.getUTCDate() + i * spacing);
    dates.push(postDate.toISOString().split("T")[0]);
  }
  return dates;
}

export class PackageSplitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PackageSplitError";
  }
}

export function splitPackageCents(totalCents: number, reads: number): number[] {
  if (!Number.isInteger(totalCents) || !Number.isInteger(reads)) {
    throw new PackageSplitError("Package price and reads must be whole numbers.");
  }
  if (reads < 1) {
    throw new PackageSplitError("Add at least one read.");
  }
  if (reads > PACKAGE_READ_CAP) {
    throw new PackageSplitError(`A package can have at most ${PACKAGE_READ_CAP} reads.`);
  }
  const base = Math.floor(totalCents / reads);
  if (base < PACKAGE_MIN_LINE_CENTS) {
    throw new PackageSplitError("Each read must be at least $0.50.");
  }
  const lines = Array.from({ length: reads }, () => base);
  lines[reads - 1] = totalCents - base * (reads - 1);
  const sum = lines.reduce((total, cents) => total + cents, 0);
  if (sum !== totalCents || lines.some((cents) => cents <= 0)) {
    throw new PackageSplitError("Package split did not add up.");
  }
  return lines;
}

export function centsToDollars(cents: number): number {
  return cents / 100;
}

/** Dollars above zero with at most two decimal places, as integer cents. */
export function packagePriceToCents(dollars: number): number | null {
  if (!Number.isFinite(dollars) || dollars <= 0) return null;
  const cents = Math.round(dollars * 100);
  if (Math.abs(dollars * 100 - cents) > 1e-6) return null;
  return cents;
}

export interface PackageLineMoney {
  price_type: "flat_rate";
  gross_rate: number;
  net_due: number;
  gross_cpm: 0;
  guaranteed_downloads: 0;
  verified: false;
}

export function packageLineMoney(cents: number): PackageLineMoney {
  const dollars = centsToDollars(cents);
  return {
    price_type: "flat_rate",
    gross_rate: dollars,
    net_due: dollars,
    gross_cpm: 0,
    guaranteed_downloads: 0,
    verified: false,
  };
}

export interface PackageLineShape {
  price_type?: string | null;
  gross_rate?: number | null;
  net_due?: number | null;
  gross_cpm?: number | null;
  guaranteed_downloads?: number | null;
}

export function packageLinesMatchSplit(lines: PackageLineShape[], splitCents: number[]): boolean {
  if (lines.length !== splitCents.length) return false;
  return lines.every((line, index) => {
    const cents = splitCents[index];
    return (
      line.price_type === "flat_rate" &&
      Math.round(Number(line.gross_rate) * 100) === cents &&
      Math.round(Number(line.net_due) * 100) === cents &&
      Number(line.gross_cpm) === 0 &&
      Number(line.guaranteed_downloads) === 0
    );
  });
}

export function packageTotalCents(deal: {
  total_gross?: number | null;
  total_net?: number | null;
}): number | null {
  const dollars = deal.total_gross ?? deal.total_net;
  if (dollars == null) return null;
  return packagePriceToCents(Number(dollars));
}

export function packageIoInput(deal: {
  ad_type?: string | null;
  num_episodes?: number | null;
  agreed_episode_count?: number | null;
  total_gross?: number | null;
  total_net?: number | null;
}): { adType: "package"; totalCents: number; reads: number } | null {
  if (deal.ad_type !== "package") return null;
  const reads = deal.num_episodes ?? deal.agreed_episode_count ?? 0;
  const shares = packageSharesForDeal({
    ad_type: "package",
    num_episodes: reads,
    total_gross: deal.total_gross,
    total_net: deal.total_net,
  });
  if (!shares) return null;
  return { adType: "package", totalCents: shares.totalCents, reads };
}

export function packageSharesForDeal(deal: {
  ad_type?: string | null;
  num_episodes: number;
  total_gross?: number | null;
  total_net?: number | null;
}): { totalCents: number; shares: number[] } | null {
  if (deal.ad_type !== "package") return null;
  const totalCents = packageTotalCents(deal);
  if (totalCents == null || !Number.isInteger(deal.num_episodes)) return null;
  try {
    return { totalCents, shares: splitPackageCents(totalCents, deal.num_episodes) };
  } catch {
    return null;
  }
}
