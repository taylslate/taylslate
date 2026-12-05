// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import SurfacesForm from "./surfaces-form";
import type { SellableSurface } from "@/lib/shows/surfaces";

const SURFACE_ID = "11111111-1111-4111-8111-111111111111";

function savedSurface(): SellableSurface {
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
  mockPush.mockReset();
});

describe("SurfacesForm continue", () => {
  it("sends the returned id on a second Continue so the new surface is updated in place", async () => {
    const bodies: Array<{ surfaces: Array<{ id?: string; type: string }> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ surfaces: [savedSurface()] }), { status: 200 });
      })
    );
    mockPush.mockImplementationOnce(() => {
      throw new Error("navigation failed");
    });

    render(<SurfacesForm initial={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Add a surface" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await screen.findByText("navigation failed");
    expect(bodies).toHaveLength(1);
    expect(bodies[0].surfaces).toHaveLength(1);
    expect(bodies[0].surfaces[0].id).toBeUndefined();
    expect(bodies[0].surfaces[0].type).toBe("newsletter");

    const again = screen.getByRole("button", { name: "Continue" });
    expect(again).toBeEnabled();
    fireEvent.click(again);

    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].surfaces).toHaveLength(1);
    expect(bodies[1].surfaces[0].id).toBe(SURFACE_ID);
    expect(bodies[1].surfaces[0].type).toBe("newsletter");
  });

  it("does not start a second request while the first save is in flight", async () => {
    const bodies: unknown[] = [];
    let release: (value: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return pending;
      })
    );

    render(<SurfacesForm initial={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Add a surface" }));
    const button = screen.getByRole("button", { name: "Continue" });

    await act(async () => {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(bodies).toHaveLength(1);

    await act(async () => {
      release(new Response(JSON.stringify({ surfaces: [savedSurface()] }), { status: 200 }));
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    expect(bodies).toHaveLength(1);
  });

  it("does not throw or clear drafts when a 200 body has no surfaces array", async () => {
    const bodies: Array<{ surfaces: Array<{ id?: string; type: string }> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ surfaces: { nope: true } }), { status: 200 });
      })
    );
    mockPush.mockImplementation(() => {
      throw new Error("navigation failed");
    });

    render(<SurfacesForm initial={[savedSurface()]} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await screen.findByText("navigation failed");
    expect(bodies).toHaveLength(1);
    expect(bodies[0].surfaces[0].id).toBe(SURFACE_ID);
    expect(bodies[0].surfaces[0].type).toBe("newsletter");

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].surfaces).toHaveLength(1);
    expect(bodies[1].surfaces[0].id).toBe(SURFACE_ID);
    expect(bodies[1].surfaces[0].type).toBe("newsletter");
  });
});
