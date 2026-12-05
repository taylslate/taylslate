// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

const getUser = vi.hoisted(() => vi.fn());

vi.mock("@/lib/brand/app-fonts", () => ({
  appDisplayFont: { variable: "font-display-var" },
  appBodyFont: { variable: "font-body-var" },
}));

vi.mock("next/image", () => ({
  default: () => null,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser,
      signOut: vi.fn(),
    },
  }),
}));

import OnboardingLayout from "./layout";
import OnboardingPage from "./page";
import WelcomeForm from "./brand/welcome/welcome-form";
import PlatformForm from "./show/platform/platform-form";

const COPPER = "#c17a45";
const PAPER = "#f2ebe1";

function expectNoLegacyPalette(container: HTMLElement) {
  const html = container.innerHTML;
  expect(html).not.toContain(COPPER);
  expect(html).not.toContain(PAPER);
  const root = container.querySelector(".onboarding-flow");
  expect(root).toBeTruthy();
  expect(root?.className).toContain("brand-app");
  expect(root?.className).toContain("bg-[var(--ts-canvas)]");
  expect(root?.className).toContain("font-display-var");
  expect(root?.className).toContain("font-body-var");
  expect(root?.className).not.toContain("bg-[var(--ts-paper)]");
}

beforeEach(() => {
  getUser.mockReset();
  getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
});

afterEach(() => {
  cleanup();
});

describe("role picker Ink & Gold", () => {
  it("renders inside brand-app with gold progress marks and no copper or paper", async () => {
    const { container } = render(
      <OnboardingLayout>
        <OnboardingPage />
      </OnboardingLayout>,
    );
    expect(await screen.findByRole("heading", { name: "Welcome to Taylslate" })).toBeInTheDocument();
    expectNoLegacyPalette(container);
    expect(container.innerHTML).toContain("var(--ts-gold)");
    expect(container.querySelector(".ts-wordmark")).toBeTruthy();
    const card = container.querySelector(".shadow-sm");
    expect(card?.className).toContain("bg-[var(--ts-paper)]");
    expect(card?.className).toContain("border-[var(--ts-hairline-on-paper)]");
  });
});

describe("brand onboarding Ink & Gold", () => {
  it("renders the welcome step on a white card with a navy primary and a gold mark", () => {
    const { container } = render(
      <OnboardingLayout>
        <WelcomeForm initialValue="" />
      </OnboardingLayout>,
    );
    expectNoLegacyPalette(container);
    const primary = screen.getByRole("button", { name: /Get started/ });
    expect(primary.className).toContain("bg-[var(--ts-accent)]");
    expect(primary.className).toContain("text-[var(--ts-accent-foreground)]");
    expect(primary.className).not.toContain("bg-[var(--ts-ink-on-paper)]");
    expect(container.innerHTML).toContain("bg-[var(--ts-gold)]");
    const field = screen.getByPlaceholderText("yourbrand.com");
    expect(field.className).toContain("bg-[var(--ts-paper)]");
    expect(field.className).toContain("border-[var(--ts-hairline-on-paper)]");
    expect(field.className).toContain("focus:border-[var(--ts-accent)]");
    expect(container.querySelector(".shadow-sm")).toBeTruthy();
  });
});

describe("show onboarding Ink & Gold", () => {
  it("renders a selected platform chip in navy and an unselected chip in white", () => {
    const { container } = render(
      <OnboardingLayout>
        <PlatformForm initialValue="podcast" />
      </OnboardingLayout>,
    );
    expectNoLegacyPalette(container);
    const selected = screen.getByRole("button", { name: /Podcast Audio show/ });
    expect(selected.className).toContain("bg-[var(--ts-accent)]");
    expect(selected.className).toContain("text-[var(--ts-accent-foreground)]");
    const open = screen.getByRole("button", { name: /YouTube Video show/ });
    expect(open.className).toContain("bg-[var(--ts-paper)]");
    expect(open.className).toContain("border-[var(--ts-hairline-on-paper)]");
    expect(open.className).not.toContain("bg-[var(--ts-accent)]");
    const primary = screen.getByRole("button", { name: /Continue/ });
    expect(primary.className).toContain("bg-[var(--ts-accent)]");
    expect(primary.className).toContain("text-[var(--ts-accent-foreground)]");
    expect(container.innerHTML).toContain("bg-[var(--ts-gold)]");
  });
});
