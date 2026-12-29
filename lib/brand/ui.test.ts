import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { tokens } from "./tokens";
import {
  field,
  fieldSurface,
  inkFilledButton,
  inkText,
  modalScrim,
  mutedText,
  panel,
  primaryButton,
  primaryFill,
  primaryTone,
  radiusStyle,
  secondaryButton,
  secondarySurface,
} from "./ui";

function classTokens(value: string): string {
  return value.split(/\s+/).filter(Boolean).sort().join(" ");
}

const BANNED_DEF =
  /^(?:export )?const (inkBtnClass|panelClass|fieldClass|mutedText|inkText|radiusStyle)\s*=/m;

const EXCLUDED = [
  "app/(dashboard)/settings/ownership/",
  "app/(dashboard)/deals/[id]/io/",
  "lib/email/",
  "components/layout/Sidebar.tsx",
];

function excluded(rel: string): boolean {
  const base = rel.split("/").pop() ?? "";
  if (base === "error.tsx" || base === "not-found.tsx" || base === "global-error.tsx") return true;
  return EXCLUDED.some((prefix) => rel === prefix || rel.startsWith(prefix));
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next") continue;
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) walk(abs, out);
    else if (name.endsWith(".ts") || name.endsWith(".tsx")) out.push(abs);
  }
  return out;
}

describe("Ink & Gold UI primitives", () => {
  it("pins the shared class strings to the .brand-app variables", () => {
    expect(primaryTone).toBe(
      "inline-flex items-center bg-[var(--ts-accent)] text-[var(--ts-accent-foreground)]",
    );
    expect(primaryFill).toBe(`${primaryTone} font-medium`);
    expect(primaryButton).toBe(`${primaryFill} hover:opacity-90 active:opacity-80`);
    expect(secondarySurface).toBe(
      "border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] font-medium",
    );
    expect(secondaryButton).toBe(
      `${secondarySurface} text-[var(--ts-ink-on-paper)] hover:bg-[var(--ts-band-shows)] active:bg-[var(--ts-band-shows)]`,
    );
    expect(panel).toBe(
      "border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)]",
    );
    expect(fieldSurface).toBe(`${panel} text-[var(--ts-ink-on-paper)]`);
    expect(field).toBe(
      `w-full ${fieldSurface} px-3 py-2 text-sm placeholder:text-[var(--ts-ink-muted-on-paper)] focus:border-[var(--ts-accent)] focus:outline-none`,
    );
    expect(mutedText).toBe("text-[var(--ts-ink-muted-on-paper)]");
    expect(inkText).toBe("text-[var(--ts-ink-on-paper)]");
    expect(modalScrim).toBe("bg-[var(--ts-ink-on-paper)]/40");
    expect(inkFilledButton).toBe(
      "inline-flex items-center justify-center bg-[var(--ts-ink-on-paper)] px-3 py-2 text-sm font-medium text-[var(--ts-paper)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50",
    );
    expect(radiusStyle).toEqual({ borderRadius: tokens.radius });
    expect(radiusStyle.borderRadius).toBe("var(--ts-radius)");

    const source = readFileSync(join(process.cwd(), "lib/brand/ui.ts"), "utf8");
    for (const hex of ["#f2ebe1", "#1c1915", "#c17a45", "#141c2b", "#1b2a4a", "#fbf7ee"]) {
      expect(source.toLowerCase()).not.toContain(hex);
    }
  });

  it("reproduces the common button, panel, and field once layout classes sit beside them", () => {
    const settingsButton =
      "inline-flex items-center bg-[var(--ts-accent)] px-4 py-2 text-sm font-medium text-[var(--ts-accent-foreground)] hover:opacity-90 active:opacity-80";
    expect(classTokens(`${primaryButton} px-4 py-2 text-sm`)).toBe(classTokens(settingsButton));

    const quietButton =
      "inline-flex items-center border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] px-4 py-2 text-sm font-medium text-[var(--ts-ink-on-paper)] hover:bg-[var(--ts-band-shows)] active:bg-[var(--ts-band-shows)] disabled:cursor-not-allowed disabled:opacity-50";
    expect(
      classTokens(
        `${secondaryButton} inline-flex items-center px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50`,
      ),
    ).toBe(classTokens(quietButton));

    const standardField =
      "w-full border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] px-3 py-2 text-sm text-[var(--ts-ink-on-paper)] placeholder:text-[var(--ts-ink-muted-on-paper)] focus:border-[var(--ts-accent)] focus:outline-none";
    expect(classTokens(field)).toBe(classTokens(standardField));
    expect(classTokens(`${panel} p-5`)).toBe(
      classTokens("border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] p-5"),
    );
  });

  it("keeps the named style constants out of owned app and components files", () => {
    const root = process.cwd();
    const offenders: string[] = [];
    for (const abs of [...walk(join(root, "app")), ...walk(join(root, "components"))]) {
      const rel = relative(root, abs);
      if (excluded(rel)) continue;
      const src = readFileSync(abs, "utf8");
      if (BANNED_DEF.test(src)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
});
