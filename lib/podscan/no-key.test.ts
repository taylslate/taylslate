import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const exec = promisify(execFile);

const ENTRY_SCRIPTS = [
  "archive/podscan/scripts/podscan-import.ts",
  "archive/podscan/scripts/seed-from-podscan.ts",
  "archive/podscan/scripts/backfill-show-demographics.ts",
  "archive/podscan/scripts/backfill-show-sponsors.ts",
  "archive/podscan/scripts/verify-podscan-email-fill.ts",
];

describe("archived Podscan entry scripts", () => {
  it.each(ENTRY_SCRIPTS)("%s refuses before it reads env or opens a connection", async (script) => {
    const result = await exec(
      "npx",
      ["tsx", script],
      {
        cwd: process.cwd(),
        env: { PATH: process.env.PATH ?? "", NODE_ENV: "test" },
        timeout: 20_000,
      }
    ).then(
      (out) => ({ code: 0, stdout: out.stdout, stderr: out.stderr }),
      (err: { code?: number; stdout?: string; stderr?: string }) => ({
        code: err.code ?? 1,
        stdout: err.stdout ?? "",
        stderr: err.stderr ?? "",
      })
    );
    const output = `${result.stdout}\n${result.stderr}`;
    expect(result.code).toBe(1);
    expect(output).toContain("This Podscan script is archived and does not run.");
    expect(output).not.toContain("ENOENT");
    expect(output).not.toContain("Missing Supabase");
    expect(output).not.toContain(".env.local");
  });
});
