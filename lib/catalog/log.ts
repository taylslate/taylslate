// Importer logs are counts and a few fixed refusals.
// Any line containing "@" is dropped, including a count line.

const COUNT_LINE = /^[A-Z][A-Za-z0-9 ]+: \d+$/;

const FIXED_LINES = new Set([
  "Refusing to write without --confirm.",
  "Refusing to write. Database is not configured.",
  "Dump is missing a required column.",
  "Dump read failed.",
  "Upsert failed.",
]);

const CONFIRM_MISMATCH = /^Refusing to write\. --confirm must equal the kept count \(\d+\)\.$/;

export function createLogger(write: (line: string) => void): (line: string) => void {
  return (line: string) => {
    if (line.includes("@")) return;
    if (COUNT_LINE.test(line) || FIXED_LINES.has(line) || CONFIRM_MISMATCH.test(line)) {
      write(line);
    }
  };
}

export function formatCounts(counts: {
  scanned: number;
  kept: number;
  duplicate: number;
  dead: number;
  language: number;
  episodeCount: number;
  stale: number;
  categories: number;
}): string[] {
  return [
    `Scanned: ${counts.scanned}`,
    `Kept: ${counts.kept}`,
    `Dropped duplicate: ${counts.duplicate}`,
    `Dropped dead: ${counts.dead}`,
    `Dropped not English: ${counts.language}`,
    `Dropped episode count under 10: ${counts.episodeCount}`,
    `Dropped newest episode older than 90 days: ${counts.stale}`,
    `Dropped no categories: ${counts.categories}`,
  ];
}
