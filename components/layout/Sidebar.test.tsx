// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

const { mockReplace, mockRefresh, mockAssign, pathnameRef } = vi.hoisted(() => ({
  mockReplace: vi.fn(),
  mockRefresh: vi.fn(),
  mockAssign: vi.fn(),
  pathnameRef: { current: "/dashboard" },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, refresh: mockRefresh }),
  usePathname: () => pathnameRef.current,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
    style,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
    style?: React.CSSProperties;
  }) => (
    <a href={href} className={className} style={style}>
      {children}
    </a>
  ),
}));

vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    width,
    height,
    className,
  }: {
    src: string;
    alt: string;
    width: number;
    height: number;
    className?: string;
  }) => (
    <img src={src} alt={alt} width={width} height={height} className={className} />
  ),
}));

vi.mock("@/components/auth/SignOutButton", () => ({
  default: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => (
    <button type="button" className={className}>
      {children}
    </button>
  ),
}));

import Sidebar from "./Sidebar";

const BANNED = /--brand-blue|--brand-orange|--brand-navy|--brand-teal|--brand-blue-light/;

beforeEach(() => {
  pathnameRef.current = "/dashboard";
  mockReplace.mockReset();
  mockRefresh.mockReset();
  mockAssign.mockReset();
  vi.stubGlobal("fetch", vi.fn());
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { assign: mockAssign },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Sidebar chrome", () => {
  it("uses the slate mark, accent primary CTA, and paper tokens for a brand", () => {
    const { container } = render(<Sidebar role="brand" displayName="Chris Taylor" />);

    expect(container.querySelector('img[src="/mark.png"]')).not.toBeNull();
    expect(screen.getByRole("link", { name: "taylslate" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
    expect(container.textContent).not.toMatch(/^\s*T\s*$/m);

    const cta = screen.getByRole("link", { name: "New Campaign" });
    expect(cta).toHaveAttribute("href", "/campaigns/new");
    expect(cta.className).toContain("bg-[var(--ts-accent)]");
    expect(cta.className).toContain("text-[var(--ts-accent-foreground)]");

    const dashboard = screen.getByRole("link", { name: "Dashboard" });
    expect(dashboard.className).toContain("bg-[var(--ts-band-brands)]");

    expect(screen.getByRole("link", { name: "Campaigns" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Shows" })).toBeNull();
    expect(screen.getByRole("link", { name: "Upgrade" })).toHaveClass(
      "text-[var(--ts-accent-text)]",
    );
    expect(screen.getByText("Free")).toBeInTheDocument();
    expect(screen.queryByText("Free Plan")).not.toBeInTheDocument();
    expect(screen.getByText("CT")).toBeInTheDocument();

    expect(container.innerHTML).not.toMatch(BANNED);
    expect(container.querySelector("[class*='from-[var(--brand-blue)]']")).toBeNull();
  });

  it("renders Tay with the Search classes and marks it active on /assistant", () => {
    const { rerender } = render(<Sidebar role="brand" assistantEnabled />);
    const tay = screen.getByRole("link", { name: "Tay" });
    const search = screen.getByRole("link", { name: "Search" });
    expect(tay).toHaveAttribute("href", "/assistant");
    expect(tay.className).toBe(search.className);
    expect(tay.className).toContain("flex items-center gap-3 px-3 py-2.5 text-sm font-medium mb-0.5");
    expect(tay.className).toContain("text-[var(--ts-ink-muted-on-paper)]");

    pathnameRef.current = "/assistant";
    rerender(<Sidebar role="brand" assistantEnabled />);
    const active = screen.getByRole("link", { name: "Tay" });
    expect(active.className).toContain("bg-[var(--ts-band-brands)]");
    expect(active.className).toContain("text-[var(--ts-ink-on-paper)]");
    expect(active.className).toContain("shadow-[inset_3px_0_0_var(--ts-gold)]");
    expect(screen.getByRole("link", { name: "Search" }).className).not.toContain(
      "bg-[var(--ts-band-brands)]"
    );
  });

  it("hides Tay unless the brand assistant link is enabled", () => {
    const { unmount } = render(<Sidebar role="brand" />);
    expect(screen.queryByRole("link", { name: "Tay" })).toBeNull();
    unmount();

    const agency = render(<Sidebar role="agency" assistantEnabled />);
    expect(screen.queryByRole("link", { name: "Tay" })).toBeNull();
    agency.unmount();

    render(<Sidebar role="show" assistantEnabled />);
    expect(screen.queryByRole("link", { name: "Tay" })).toBeNull();
  });

  it("keeps show-role nav and the Add Show CTA", () => {
    render(<Sidebar role="show" />);
    expect(screen.getByRole("link", { name: "Shows" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Campaigns" })).toBeNull();
    expect(screen.getByRole("link", { name: "Add Show" })).toHaveAttribute(
      "href",
      "/shows",
    );
  });

  it("keeps admin test-login and view-as switch", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ url: "/callback?token_hash=x" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <Sidebar
        role="brand"
        isAdmin
        canSwitchTo="show"
        testAccounts={[{ key: "brand1", label: "Test Brand 1" }]}
      />,
    );

    expect(
      screen.getByRole("link", { name: "Managed brands" }),
    ).toHaveAttribute("href", "/admin/brands");
    const internal = screen.getByText("Internal");
    const testLogin = screen.getByRole("button", { name: "Log in as Test Brand 1" });
    expect(internal.parentElement).toContainElement(testLogin);
    expect(internal.parentElement).not.toContainElement(
      screen.getByRole("button", { name: "View as show" }),
    );
    expect(internal.className).toContain("text-[11px]");
    expect(internal.className).toContain("text-[var(--ts-ink-muted-on-paper)]");
    expect(internal.className).not.toContain("text-[10px]");
    const viewAs = screen.getByText("View as", { exact: true });
    expect(viewAs.className).toContain("text-[11px]");
    expect(viewAs.className).toContain("text-[var(--ts-ink-muted-on-paper)]");
    expect(screen.getByRole("button", { name: "View as show" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Log in as Test Brand 1" }));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/test-login",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ key: "brand1" }),
      }),
    );
  });

  it("renders the mode switch on the brand layout and the show layout", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = render(<Sidebar role="brand" canSwitchTo="show" displayName="Chris Taylor" />);
    const toShow = screen.getByRole("button", { name: "View as show" });
    expect(toShow).toBeInTheDocument();
    expect(toShow).toHaveTextContent("Brands");
    expect(screen.getByRole("link", { name: "Campaigns" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Shows" })).toBeNull();
    expect(toShow.className).toContain("bg-[var(--ts-band-brands)]");
    expect(toShow.className).toContain("text-[var(--ts-ink-on-paper)]");
    expect(toShow.innerHTML).toContain("text-[var(--ts-accent-text)]");
    expect(toShow.innerHTML).toContain(
      "text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ts-accent-text)]",
    );
    expect(toShow.innerHTML).not.toContain("text-[10px]");
    expect(toShow.querySelector("svg")?.getAttribute("class")).toContain("text-[var(--ts-gold)]");
    fireEvent.click(toShow);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/view-mode",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ mode: "show" }),
      }),
    );
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/dashboard");
    });
    expect(mockRefresh).toHaveBeenCalled();
    unmount();

    fetchMock.mockClear();
    render(<Sidebar role="show" canSwitchTo="brand" displayName="Chris Taylor" />);
    const toBrand = screen.getByRole("button", { name: "View as brand" });
    expect(toBrand).toBeInTheDocument();
    expect(toBrand).toHaveTextContent("Shows");
    expect(screen.getByRole("link", { name: "Shows" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Campaigns" })).toBeNull();
    expect(screen.queryByRole("button", { name: "View as show" })).toBeNull();
    expect(toBrand.className).toContain("bg-[var(--ts-band-brands)]");
    expect(toBrand.querySelector("svg")?.getAttribute("class")).toContain("text-[var(--ts-gold)]");
    mockReplace.mockClear();
    mockRefresh.mockClear();
    fireEvent.click(toBrand);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/view-mode",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ mode: "brand" }),
      }),
    );
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/dashboard");
    });
    expect(mockRefresh).toHaveBeenCalled();
  });

  it("keeps the agent option hidden for a non-admin", () => {
    render(<Sidebar role="brand" canSwitchTo="show" displayName="Chris Taylor" />);
    expect(screen.queryByRole("button", { name: "No test agent configured" })).toBeNull();
    expect(screen.queryByText(/Viewing as/)).toBeNull();
  });

  it("shows the admin view switch, a disabled agent, and a one-click exit", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") {
        return {
          ok: true,
          json: async () => ({
            viewAs: "show",
            label: "Test Show 1",
            agentConfigured: false,
          }),
        };
      }
      return { ok: true, json: async () => ({ ok: true, viewAs: null }) };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<Sidebar role="show" isAdmin displayName="Chris Taylor" />);

    expect(await screen.findByText("Viewing as Test Show 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Brand" })).toBeEnabled();
    expect(screen.getByRole("button", { name: /^Show$/ })).toBeEnabled();
    const agent = screen.getByRole("button", { name: "No test agent configured" });
    expect(agent).toBeDisabled();
    expect(screen.queryByRole("button", { name: "View as brand" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Exit" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/view-mode",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ mode: "clear" }),
        }),
      );
    });
    expect(mockReplace).toHaveBeenCalledWith("/dashboard");
    expect(mockRefresh).toHaveBeenCalled();
  });

  it("hides the plan label and Upgrade link on a show account", () => {
    const { rerender } = render(
      <Sidebar role="show" displayName="North Shore" planLabel="Pilot" />,
    );
    expect(screen.queryByRole("link", { name: "Upgrade" })).toBeNull();
    expect(screen.queryByText("Pilot")).toBeNull();
    expect(screen.queryByText("Free")).toBeNull();
    expect(screen.getByText("North Shore")).toBeInTheDocument();
    expect(screen.getByText("NS")).toBeInTheDocument();

    rerender(<Sidebar role="show" planLabel="Scale" />);
    expect(screen.queryByRole("link", { name: "Upgrade" })).toBeNull();
    expect(screen.queryByText("Scale")).toBeNull();
    expect(screen.queryByText("Free")).toBeNull();

    rerender(<Sidebar role="brand" displayName="North Shore" planLabel="Pilot" />);
    expect(screen.getByText("Pilot")).toBeInTheDocument();
    expect(screen.queryByText("North Shore")).toBeNull();
    const upgrade = screen.getByRole("link", { name: "Upgrade" });
    expect(upgrade).toHaveAttribute("href", "/settings");
    expect(upgrade).toHaveClass("text-[var(--ts-accent-text)]");
  });

  it("shows the signed-in plan name", () => {
    const { rerender } = render(
      <Sidebar role="brand" displayName="Chris Taylor" planLabel="Pilot" />,
    );
    expect(screen.getByText("Pilot")).toBeInTheDocument();
    expect(screen.queryByText("Free Plan")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Upgrade" })).toHaveAttribute("href", "/settings");

    rerender(<Sidebar role="brand" displayName="Chris Taylor" planLabel="Scale" />);
    expect(screen.getByText("Scale")).toBeInTheDocument();

    rerender(<Sidebar role="brand" displayName="Chris Taylor" planLabel="Agency" />);
    expect(screen.getByText("Agency")).toBeInTheDocument();
  });

  it("posts show from the admin view switch", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, viewAs: "show", label: "Test Show 1" }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    render(<Sidebar role="brand" isAdmin displayName="Chris Taylor" />);
    fireEvent.click(screen.getByRole("button", { name: /^Show$/ }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/view-mode",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ mode: "show" }),
        }),
      );
    });
  });
});
