// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import ShowSurfacesSettingsForm from "./show-surfaces-form";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

const SURFACE_ID = "11111111-1111-4111-8111-111111111111";

function savedSurface() {
  return {
    id: SURFACE_ID,
    show_id: "show-1",
    type: "newsletter",
    audience_size: null,
    format: null,
    min_buy: null,
    creative_constraints: null,
    lead_time_days: null,
    posting_owner: "creator",
    price: null,
    notes: null,
    published: true,
    handle: null,
    profile_url: null,
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ShowSurfacesSettingsForm save", () => {
  it("sends the returned id on a second save so the new surface is updated in place", async () => {
    const bodies: Array<{ surfaces: Array<{ id?: string; type: string }> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ surfaces: [savedSurface()] }), { status: 200 });
      })
    );

    render(<ShowSurfacesSettingsForm initial={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Add a surface" }));
    fireEvent.click(screen.getByRole("button", { name: "Save surfaces" }));
    await screen.findByText("Saved.");

    expect(bodies[0].surfaces).toHaveLength(1);
    expect(bodies[0].surfaces[0].id).toBeUndefined();
    expect(bodies[0].surfaces[0].type).toBe("newsletter");

    fireEvent.click(screen.getByRole("button", { name: "Save surfaces" }));
    await waitFor(() => expect(bodies).toHaveLength(2));

    expect(bodies[1].surfaces).toHaveLength(1);
    expect(bodies[1].surfaces[0].id).toBe(SURFACE_ID);
    expect(bodies[1].surfaces[0].type).toBe("newsletter");
  });
});
