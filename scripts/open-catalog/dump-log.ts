import { DumpError, openDump, type DumpHandle } from "../../lib/catalog/dump";
import type { FilterCounts } from "../../lib/catalog/filter";
import { createLogger, formatCounts } from "../../lib/catalog/log";

export function logged(write?: (line: string) => void): (line: string) => void {
  return createLogger(write ?? (() => undefined));
}

export function openLoggedDump(dumpPath: string, log: (line: string) => void): DumpHandle | null {
  try {
    return openDump(dumpPath);
  } catch (err) {
    log(dumpFailure(err));
    return null;
  }
}

export function loadCounts(
  dump: DumpHandle,
  now: Date,
  log: (line: string) => void,
  print: boolean
): FilterCounts | null {
  const nowSeconds = Math.floor(now.getTime() / 1000);
  try {
    const counts = dump.count(nowSeconds);
    if (print) {
      for (const line of formatCounts(counts)) log(line);
    }
    return counts;
  } catch (err) {
    log(dumpFailure(err));
    return null;
  }
}

export function refuseConfirm(confirm: number | null, kept: number, log: (line: string) => void): boolean {
  if (confirm == null) {
    log("Refusing to write without --confirm.");
    return true;
  }
  if (confirm !== kept) {
    log(`Refusing to write. --confirm must equal the kept count (${kept}).`);
    return true;
  }
  return false;
}

function dumpFailure(err: unknown): string {
  return err instanceof DumpError && err.kind === "schema" ? "Dump is missing a required column." : "Dump read failed.";
}
