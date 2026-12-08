// @vitest-environment jsdom

import type { ReactElement } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import {
  SHOW_SEARCH_DEBOUNCE_MS,
  SHOW_SEARCH_LIMIT,
  sanitizeShowSearch,
  showSearchPath,
  toPublicShow,
} from "./search-client";

const mocks = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  getEffectiveRole: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: mocks.getAuthenticatedUser,
  getEffectiveRole: mocks.getEffectiveRole,
}));

import ShowSearchPage from "./page";
import ShowSearchClient from "./search-client";

const VISIBLE_ID = "8f3c1a20-4b6e-4c11-9a2d-111111111111";
const HIDDEN_ID = "8f3c1a20-4b6e-4c11-9a2d-222222222222";

const visibleShow = {
  id: VISIBLE_ID,
  name: "Acquired",
  platform: "podcast",
  audience_size: 12400,
  categories: ["Business", "Technology"],
  is_discoverable: true,
  contact: { name: "Host", email: "host@show.test", method: "email" },
  rate_card: { midroll_cpm: 25 },
};

const hiddenShow = {
  id: HIDDEN_ID,
  name: "Secret Show",
  platform: "youtube",
  audience_size: 90000,
  categories: ["News"],
  is_discoverable: false,
  contact: { name: "Hidden", email: "hidden@show.test", method: "email" },
  rate_card: { flat_rate: 8000 },
};

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })
  );
}

function expectNoEmDash(container: HTMLElement) {
  expect(container.textContent ?? "").not.toContain("\u2014");
  expect(container.innerHTML).not.toContain("\u2014");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("sanitizeShowSearch", () => {
  it("trims, caps at 100 characters, and escapes LIKE wildcards", () => {
    expect(sanitizeShowSearch("  100%_growth\\  ")).toBe("100\\%\\_growth\\\\");
    expect(sanitizeShowSearch(`  ${"a".repeat(150)}  `)).toBe("a".repeat(100));
    expect(sanitizeShowSearch("   ")).toBe("");
  });

  it("puts the escaped search and a 50 row cap on the request", () => {
    const path = showSearchPath("100%_off");
    expect(path).not.toBeNull();
    const url = new URL(path!, "http://localhost");
    expect(url.pathname).toBe("/api/shows");
    expect(url.searchParams.get("search")).toBe("100\\%\\_off");
    expect(url.searchParams.get("limit")).toBe(String(SHOW_SEARCH_LIMIT));
    expect(SHOW_SEARCH_LIMIT).toBe(50);
  });
});

describe("toPublicShow", () => {
  it("drops a hidden show and keeps a discoverable show without contact or rates", () => {
    expect(toPublicShow(hiddenShow)).toBeNull();
    expect(toPublicShow(visibleShow)).toEqual({
      id: VISIBLE_ID,
      name: "Acquired",
      platform: "podcast",
      categories: ["Business", "Technology"],
      verified: false,
    });
  });

  it("keeps verified only when the payload boolean is true", () => {
    expect(toPublicShow({ ...visibleShow, verified: true })?.verified).toBe(true);
    expect(
      toPublicShow({
        ...visibleShow,
        verified: "true",
        ownership_status: "verified",
        is_verified: true,
        is_claimed: true,
      })?.verified
    ).toBe(false);
    expect(toPublicShow({ ...visibleShow, ownership_status: "claimed" })).not.toHaveProperty(
      "ownership_status"
    );
  });

  it("does not copy audience size or a stored range onto the public show", () => {
    const ranged = toPublicShow({ ...visibleShow, audience_low: 5_000, audience_high: 25_000 });
    expect(ranged).not.toHaveProperty("audienceSize");
    expect(ranged).not.toHaveProperty("audienceLow");
    expect(ranged).not.toHaveProperty("audienceHigh");
    expect(JSON.stringify(ranged)).not.toContain("12400");
    expect(JSON.stringify(ranged)).not.toContain("5000");
  });
});

describe("ShowSearchPage", () => {
  it("sends a signed-out visitor to login", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue(null);
    await expect(ShowSearchPage()).rejects.toThrow("REDIRECT:/login");
    expect(mocks.getEffectiveRole).not.toHaveBeenCalled();
  });

  it("sends a role-less account to onboarding", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
    mocks.getEffectiveRole.mockResolvedValue(null);
    await expect(ShowSearchPage()).rejects.toThrow("REDIRECT:/onboarding");
  });

  it("renders search for a brand and for an agency", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
    for (const role of ["brand", "agency"]) {
      mocks.getEffectiveRole.mockResolvedValueOnce({ effectiveRole: role });
      const view = render((await ShowSearchPage()) as ReactElement);
      expect(screen.getByRole("searchbox", { name: "Search shows" })).toBeInTheDocument();
      expectNoEmDash(view.container);
      cleanup();
    }
  });

  it("sends an agent and a show back to the dashboard", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
    for (const role of ["agent", "show"]) {
      mocks.getEffectiveRole.mockResolvedValueOnce({ effectiveRole: role });
      await expect(ShowSearchPage()).rejects.toThrow("REDIRECT:/dashboard");
    }
  });
});

describe("ShowSearchClient", () => {
  it("asks for a name before it calls the API", () => {
    render(<ShowSearchClient />);
    expect(screen.getByText("Type a show name.")).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows a brand the matching discoverable show and links to its CRM page", async () => {
    vi.mocked(fetch).mockImplementation(() => jsonResponse([visibleShow, hiddenShow]));
    const user = userEvent.setup();
    const view = render(<ShowSearchClient />);
    await user.type(screen.getByRole("searchbox", { name: "Search shows" }), "Acquired");

    expect(await screen.findByRole("link", { name: /Acquired/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Acquired/ })).toHaveAttribute(
      "href",
      `/crm/${VISIBLE_ID}`
    );
    expect(screen.getByText("podcast")).toBeInTheDocument();
    expect(screen.queryByText(/downloads/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/12,400/)).not.toBeInTheDocument();
    expect(screen.getByText(/Business, Technology/)).toBeInTheDocument();
    expect(screen.queryByText("Secret Show")).not.toBeInTheDocument();
    expect(screen.queryByText("host@show.test")).not.toBeInTheDocument();
    expect(screen.queryByText("hidden@show.test")).not.toBeInTheDocument();
    expect(screen.queryByText("$25")).not.toBeInTheDocument();
    expect(screen.queryByText("8000")).not.toBeInTheDocument();
    expectNoEmDash(view.container);

    await waitFor(() => expect(fetch).toHaveBeenCalled());
    const url = new URL(String(vi.mocked(fetch).mock.calls.at(-1)?.[0]), "http://localhost");
    expect(url.searchParams.get("search")).toBe("Acquired");
    expect(url.searchParams.get("limit")).toBe("50");
  });

  it("does not print a stored audience range or a download count", async () => {
    vi.mocked(fetch).mockImplementation(() =>
      jsonResponse([
        { ...visibleShow, audience_low: 5_000, audience_high: 25_000 },
        {
          ...visibleShow,
          id: "8f3c1a20-4b6e-4c11-9a2d-333333333333",
          name: "Plain Show",
          audience_low: null,
          audience_high: null,
        },
      ])
    );
    const user = userEvent.setup();
    const view = render(<ShowSearchClient />);
    await user.type(screen.getByRole("searchbox", { name: "Search shows" }), "Acquired");

    expect(await screen.findByRole("link", { name: /Plain Show/ })).toBeInTheDocument();
    expect(screen.queryByText(/downloads/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/5k/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/12,400/)).not.toBeInTheDocument();
    expect(screen.queryByText("host@show.test")).not.toBeInTheDocument();
    expectNoEmDash(view.container);
  });

  it("escapes wildcards on the request a brand sends", async () => {
    vi.mocked(fetch).mockImplementation(() => jsonResponse([]));
    const user = userEvent.setup();
    render(<ShowSearchClient />);
    await user.type(screen.getByRole("searchbox", { name: "Search shows" }), "100%_off");

    await waitFor(() => expect(fetch).toHaveBeenCalled(), {
      timeout: SHOW_SEARCH_DEBOUNCE_MS + 1000,
    });
    const url = new URL(String(vi.mocked(fetch).mock.calls.at(-1)?.[0]), "http://localhost");
    expect(url.searchParams.get("search")).toBe("100\\%\\_off");
    expect(await screen.findByText("No shows match that search.")).toBeInTheDocument();
  });

  it("shows an error when the call is unauthorized", async () => {
    vi.mocked(fetch).mockImplementation(() =>
      jsonResponse({ error: "Unauthorized" }, 401)
    );
    const user = userEvent.setup();
    render(<ShowSearchClient />);
    await user.type(screen.getByRole("searchbox", { name: "Search shows" }), "Acquired");

    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in to search shows.");
    expect(screen.queryByRole("link", { name: /Acquired/ })).not.toBeInTheDocument();
  });

  it("shows an error when the search fails", async () => {
    vi.mocked(fetch).mockImplementation(() => jsonResponse({ error: "Failed" }, 500));
    const user = userEvent.setup();
    render(<ShowSearchClient />);
    await user.type(screen.getByRole("searchbox", { name: "Search shows" }), "Acquired");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load shows.");
  });

  it("lists matching YouTube creators under the shows", async () => {
    const channelId = "UCabcdefghijklmnopqrstuv";
    vi.mocked(fetch).mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/api/library/creators")) {
        return jsonResponse([
          {
            channelId,
            title: "Sauna Lab",
            thumbnailUrl: null,
            country: "US",
            subscriberCount: 12000,
            videoCount: 40,
            averageViews: 22000,
            averageViewsLabel: "recent",
            nicheTags: ["Health", "Home"],
            youtubeUrl: `https://www.youtube.com/channel/${channelId}`,
            contact_address: "hidden@creator.test",
          },
        ]);
      }
      return jsonResponse([visibleShow, hiddenShow]);
    });
    const user = userEvent.setup();
    const view = render(<ShowSearchClient />);
    await user.type(screen.getByRole("searchbox", { name: "Search shows" }), "Acquired");

    const showLink = await screen.findByRole("link", { name: /Acquired/ });
    const creatorLink = await screen.findByRole("link", { name: /Sauna Lab/ });
    expect(showLink).toHaveAttribute("href", `/crm/${VISIBLE_ID}`);
    expect(creatorLink).toHaveAttribute("href", `/shows/search/youtube/${channelId}`);
    expect(screen.getByRole("heading", { name: "YouTube creators" })).toBeInTheDocument();
    expect(screen.getByText("YouTube")).toBeInTheDocument();
    expect(screen.queryByText(/22,000/)).not.toBeInTheDocument();
    expect(screen.queryByText(/recent views/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Health/)).toBeInTheDocument();
    expect(screen.getByText(/not from YouTube/)).toBeInTheDocument();
    expect(screen.queryByText("Home")).not.toBeInTheDocument();
    expect(screen.queryByText("hidden@creator.test")).not.toBeInTheDocument();
    expect(screen.queryByText("host@show.test")).not.toBeInTheDocument();
    expect(
      showLink.compareDocumentPosition(creatorLink) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expectNoEmDash(view.container);

    const urls = vi.mocked(fetch).mock.calls.map((call) => String(call[0]));
    const libraryUrl = new URL(
      urls.find((url) => url.includes("/api/library/creators"))!,
      "http://localhost"
    );
    const showUrl = new URL(
      urls.find((url) => url.includes("/api/shows"))!,
      "http://localhost"
    );
    expect(libraryUrl.searchParams.get("search")).toBe(showUrl.searchParams.get("search"));
    expect(libraryUrl.searchParams.get("search")).toBe("Acquired");
  });

  it("sends the same escaped term to the library search", async () => {
    vi.mocked(fetch).mockImplementation(() => jsonResponse([]));
    const user = userEvent.setup();
    render(<ShowSearchClient />);
    await user.type(screen.getByRole("searchbox", { name: "Search shows" }), "100%_off");
    await waitFor(() => expect(fetch).toHaveBeenCalled(), {
      timeout: SHOW_SEARCH_DEBOUNCE_MS + 1000,
    });
    const urls = vi.mocked(fetch).mock.calls.map((call) => String(call[0]));
    const libraryUrl = new URL(
      urls.filter((url) => url.includes("/api/library/creators")).at(-1)!,
      "http://localhost"
    );
    const showUrl = new URL(
      urls.filter((url) => url.includes("/api/shows")).at(-1)!,
      "http://localhost"
    );
    expect(libraryUrl.searchParams.get("search")).toBe("100\\%\\_off");
    expect(showUrl.searchParams.get("search")).toBe("100\\%\\_off");
  });

  it("keeps the show results when the library call fails", async () => {
    vi.mocked(fetch).mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/api/library/creators")) return jsonResponse({ error: "Failed" }, 500);
      return jsonResponse([visibleShow]);
    });
    const user = userEvent.setup();
    render(<ShowSearchClient />);
    await user.type(screen.getByRole("searchbox", { name: "Search shows" }), "Acquired");
    expect(await screen.findByRole("link", { name: /Acquired/ })).toHaveAttribute(
      "href",
      `/crm/${VISIBLE_ID}`
    );
    expect(screen.queryByRole("heading", { name: "YouTube creators" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not replace show results with the sign-in message when only the library call is unauthorized", async () => {
    vi.mocked(fetch).mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/api/library/creators")) {
        return jsonResponse({ error: "Unauthorized" }, 401);
      }
      return jsonResponse([visibleShow]);
    });
    const user = userEvent.setup();
    render(<ShowSearchClient />);
    await user.type(screen.getByRole("searchbox", { name: "Search shows" }), "Acquired");
    expect(await screen.findByRole("link", { name: /Acquired/ })).toBeInTheDocument();
    expect(screen.queryByText("Sign in to search shows.")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "YouTube creators" })).not.toBeInTheDocument();
  });

  it("shows a Verified badge only when the show is verified", async () => {
    vi.mocked(fetch).mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/api/library/creators")) return jsonResponse([]);
      return jsonResponse([
        { ...visibleShow, verified: true },
        {
          ...visibleShow,
          id: HIDDEN_ID,
          name: "Open Desk",
          is_discoverable: true,
          ownership_status: "claimed",
          is_claimed: true,
          verified: false,
        },
      ]);
    });
    const user = userEvent.setup();
    const view = render(<ShowSearchClient />);
    await user.type(screen.getByRole("searchbox", { name: "Search shows" }), "Acquired");

    const verifiedLink = await screen.findByRole("link", { name: /Acquired/ });
    expect(verifiedLink).toHaveTextContent("Verified");
    expect(verifiedLink.querySelector("[data-testid='verified-badge']")).toHaveAccessibleName(
      "Verified show"
    );
    const open = screen.getByRole("link", { name: /Open Desk/ });
    expect(open.querySelector("[data-testid='verified-badge']")).toBeNull();
    expect(view.container.textContent).not.toContain("Claimed");
    expect(view.container.textContent).not.toMatch(/ownership_status/);
    expect(screen.queryAllByText("Verified")).toHaveLength(1);
  });
});
