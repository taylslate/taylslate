import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { subscriptionStatusLabel } from "./subscription-status-label";

describe("subscriptionStatusLabel", () => {
  it("maps the known statuses to plain English", () => {
    expect(subscriptionStatusLabel("none")).toBe("No subscription");
    expect(subscriptionStatusLabel("active")).toBe("Active");
    expect(subscriptionStatusLabel("trialing")).toBe("Trial");
    expect(subscriptionStatusLabel("past_due")).toBe("Payment past due");
    expect(subscriptionStatusLabel("canceled")).toBe("Canceled");
    expect(subscriptionStatusLabel("incomplete")).toBe("Incomplete");
  });

  it("hides unknown values instead of printing the raw code", () => {
    expect(subscriptionStatusLabel("unpaid")).toBeNull();
    expect(subscriptionStatusLabel("incomplete_expired")).toBeNull();
    expect(subscriptionStatusLabel("paused")).toBeNull();
    expect(subscriptionStatusLabel("NONE")).toBeNull();
    expect(subscriptionStatusLabel(" past_due ")).toBeNull();
    expect(subscriptionStatusLabel("")).toBeNull();
    expect(subscriptionStatusLabel(null)).toBeNull();
    expect(subscriptionStatusLabel(undefined)).toBeNull();
  });

  it("is display-only on the billing page", () => {
    const page = readFileSync(
      join(process.cwd(), "app/(dashboard)/settings/billing/page.tsx"),
      "utf8",
    );
    const view = readFileSync(
      join(process.cwd(), "app/(dashboard)/settings/billing/billing-view.tsx"),
      "utf8",
    );
    const client = readFileSync(
      join(process.cwd(), "app/(dashboard)/settings/billing/billing-client.tsx"),
      "utf8",
    );
    expect(page).toContain("subscription_status");
    expect(page).toContain("subscriptionStatus:");
    expect(page).not.toContain("subscriptionStatusLabel");
    expect(view).toContain("subscriptionStatusLabel(snapshot.subscriptionStatus)");
    expect(view).not.toContain("{snapshot.subscriptionStatus}");
    expect(client).not.toContain("{initial.subscriptionStatus}");
    expect(client).not.toContain("subscriptionStatusLabel");
  });
});
