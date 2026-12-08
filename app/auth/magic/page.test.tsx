// @vitest-environment jsdom

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("sent=1"),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next/image", () => ({
  default: () => null,
}));
vi.mock("@/lib/brand/app-fonts", () => ({
  appDisplayFont: { variable: "font-display-var" },
  appBodyFont: { variable: "font-body-var" },
}));

import MagicLandingPage from "./page";

afterEach(() => cleanup());

describe("MagicLandingPage", () => {
  it("renders the sent state inside brand-app without copper or paper", () => {
    const { container } = render(<MagicLandingPage />);
    const heading = screen.getByRole("heading", { level: 1, name: "Check your email" });
    expect(heading.className).not.toContain("font-semibold");
    const shell = container.querySelector(".brand-app");
    expect(shell).not.toBeNull();
    expect(shell?.className).toContain("font-display-var");
    expect(shell?.className).toContain("font-body-var");
    expect(shell?.className).toContain("bg-[var(--ts-canvas)]");
    expect(container.innerHTML).not.toContain("#c17a45");
    expect(container.innerHTML).not.toContain("#f2ebe1");
    expect(container.innerHTML).toContain("shadow-sm");
    expect(container.innerHTML).toContain("bg-[var(--ts-paper)]");
  });
});
