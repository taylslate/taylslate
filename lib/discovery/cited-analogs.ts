// Analog names the model cites are displayable only when they are in the
// pattern library (or, on replay, already stored as a library match).

export function partitionAnalogs(
  cited: readonly string[],
  allowedNames: readonly string[]
): { kept: string[]; dropped: string[] } {
  const library = new Map<string, string>();
  for (const name of allowedNames) {
    const trimmed = name.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!library.has(key)) library.set(key, trimmed);
  }

  const kept: string[] = [];
  const dropped: string[] = [];
  const seen = new Set<string>();
  for (const raw of cited) {
    const trimmed = raw.trim();
    const key = trimmed.toLowerCase();
    if (!key) continue;
    const match = library.get(key);
    if (!match) {
      dropped.push(trimmed);
      continue;
    }
    if (seen.has(match.toLowerCase())) continue;
    seen.add(match.toLowerCase());
    kept.push(match);
  }
  return { kept, dropped };
}

export function presentCitedRing(
  ring: { analog_campaigns: string[]; reasoning: string },
  allowedNames: readonly string[]
): { analog_campaigns: string[]; reasoning: string } {
  const { kept, dropped } = partitionAnalogs(ring.analog_campaigns, allowedNames);
  const scrubbed =
    dropped.length > 0 ? scrubDroppedBrands(ring.reasoning, dropped) : ring.reasoning;
  return {
    analog_campaigns: kept,
    reasoning:
      dropped.length > 0 && !scrubbed
        ? "No pattern-library analog was cited for this ring."
        : scrubbed,
  };
}

/** Remove brand names that were not in the library. A name must stand alone,
 *  so a shorter dropped token cannot eat a longer kept name. */
export function scrubDroppedBrands(text: string, dropped: readonly string[]): string {
  let next = text;
  const names = [...dropped]
    .map((name) => name.trim())
    .filter((name) => name.length >= 3)
    .sort((a, b) => b.length - a.length);
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    next = next.replace(new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "gi"), "");
  }
  return next
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .trim();
}
