// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

const { mockPush, mockRefresh, signInWithPassword, mockReset, tokenState, searchState } =
  vi.hoisted(() => ({
    mockPush: vi.fn(),
    mockRefresh: vi.fn(),
    signInWithPassword: vi.fn(),
    mockReset: vi.fn(),
    // The stubbed Turnstile widget issues this token on mount. Set to null to
    // simulate the disabled (no site key / local dev) path.
    tokenState: { current: "tok-test" as string | null },
    searchState: { current: "" },
  }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  useSearchParams: () => new URLSearchParams(searchState.current),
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
    // Test double so the wordmark assertion can see the mark src.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} width={width} height={height} className={className} />
  ),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { signInWithPassword } }),
}));
vi.mock("@/lib/brand/app-fonts", () => ({
  appDisplayFont: { variable: "font-display-var" },
  appBodyFont: { variable: "font-body-var" },
}));
vi.mock("@/components/auth/turnstile-widget", async () => {
  const { forwardRef, useEffect, useImperativeHandle } = await import("react");
  return {
    TurnstileWidget: forwardRef(function Stub(
      { onVerify }: { onVerify: (t: string) => void },
      ref: React.Ref<{ reset: () => void }>,
    ) {
      useImperativeHandle(ref, () => ({ reset: mockReset }), []);
      useEffect(() => {
        if (tokenState.current) onVerify(tokenState.current);
      }, [onVerify]);
      return null;
    }),
  };
});

import LoginPage from "./page";

const fetchMock = vi.fn();

function fillEmail(value = "jane@example.com") {
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value },
  });
}

const SENT_NOTICE =
  "If an account exists for this email, we sent a 6-digit code. New here? Sign up.";

async function expectSameSentNotice() {
  const lead = await screen.findByText(
    /If an account exists for this email, we sent a 6-digit code\. New here\?/,
  );
  const notice = lead.closest("p");
  if (!notice) throw new Error("missing sent notice");
  expect(notice.textContent?.replace(/\s+/g, " ").trim()).toBe(SENT_NOTICE);
  expect(within(notice).getByRole("link", { name: "Sign up" })).toHaveAttribute(
    "href",
    "/signup",
  );
  expect(
    screen.queryByText("If there's an account for that email, we sent a 6-digit code."),
  ).toBeNull();
  expect(screen.queryByText(/No account for that email/i)).toBeNull();
  expect(screen.queryByRole("link", { name: /sign up instead/i })).toBeNull();
}

function expandPassword() {
  fireEvent.click(screen.getByRole("button", { name: /use a password instead/i }));
}

function fillAndSubmitPassword() {
  fillEmail();
  expandPassword();
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "hunter2secret" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^log in$/i }));
}

beforeEach(() => {
  signInWithPassword.mockReset();
  mockPush.mockReset();
  mockRefresh.mockReset();
  mockReset.mockReset();
  tokenState.current = "tok-test";
  searchState.current = "";
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ ok: true }),
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function expectInkAndGold(container: HTMLElement) {
  const shell = container.querySelector(".brand-app");
  expect(shell).not.toBeNull();
  expect(shell?.className).toContain("font-display-var");
  expect(shell?.className).toContain("font-body-var");
  expect(shell?.className).toContain("bg-[var(--ts-canvas)]");
  const html = container.innerHTML;
  expect(html).not.toContain("#c17a45");
  expect(html).not.toContain("#f2ebe1");
  expect(html).toContain("shadow-sm");
  expect(html).toContain("bg-[var(--ts-paper)]");
  expect(html).toContain("border-[var(--ts-hairline-on-paper)]");
}

describe("LoginPage", () => {
  it("is ink and gold, code first, no clap, no AI-powered copy", () => {
    const { container } = render(<LoginPage />);
    expectInkAndGold(container);
    expect(container.querySelector(".marketing-page")).not.toBeNull();
    expect(container.querySelector('img[src="/mark.png"]')).not.toBeNull();
    expect(screen.getByRole("link", { name: "taylslate" })).toHaveAttribute(
      "href",
      "/",
    );
    const getStarted = screen.getByRole("link", { name: "Get started" });
    expect(getStarted).toHaveAttribute("href", "/signup");
    expect(getStarted.className).toContain("bg-[var(--ts-accent)]");
    expect(getStarted.className).toContain("text-[var(--ts-accent-foreground)]");
    expect(getStarted.className).not.toContain("#c17a45");
    const send = screen.getByRole("button", { name: "Send code" });
    expect(send.className).toContain("bg-[var(--ts-accent)]");
    expect(send.className).toContain("text-[var(--ts-accent-foreground)]");
    expect(
      screen.getByRole("heading", { level: 1, name: "Log in" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Send code" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send magic link" })).toBeNull();
    expect(screen.queryByRole("link", { name: /magic link/i })).toBeNull();
    expect(screen.queryByText(/uses a brand login/i)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Use a password instead" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use a password instead" }));
    const passwordLogin = screen.getByRole("button", { name: "Log in" });
    expect(passwordLogin.className).toContain("border-[var(--ts-hairline-on-paper)]");
    expect(passwordLogin.className).toContain("bg-[var(--ts-paper)]");
    expect(passwordLogin.className).not.toContain("bg-[var(--ts-accent)]");
    expect(screen.queryByText(/AI-powered/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /switch to/i })).toBeNull();
    expect(container.textContent).not.toMatch(/AI-powered/i);
  });

  it("sends a 6-digit code for a valid email", async () => {
    render(<LoginPage />);
    fillEmail("jane@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/login/otp",
      expect.objectContaining({
        method: "POST",
      }),
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.email).toBe("jane@example.com");
    expect(await screen.findByLabelText("Code")).toBeInTheDocument();
    await expectSameSentNotice();
    expect(screen.getByRole("heading", { level: 1, name: "Log in" })).toBeInTheDocument();
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it("shows the same notice for an unknown email", async () => {
    render(<LoginPage />);
    fillEmail("nobody@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await expectSameSentNotice();
    expect(screen.getByRole("heading", { level: 1, name: "Log in" })).toBeInTheDocument();
    const signUpLinks = screen.getAllByRole("link", { name: "Sign up" });
    const hrefs = signUpLinks.map((link) => link.getAttribute("href"));
    // The sent notice and the footer both point at /signup; the one
    // show/creator link points at /signup/show.
    expect(hrefs.filter((href) => href === "/signup").length).toBeGreaterThan(1);
    expect(hrefs.filter((href) => href === "/signup/show")).toHaveLength(1);
  });

  it("links a new show or creator to the email-code sign-up", () => {
    render(<LoginPage />);
    const lead = screen.getByText(/New show or creator\?/);
    const paragraph = lead.closest("p");
    if (!paragraph) throw new Error("missing show sign-up line");
    expect(within(paragraph).getByRole("link", { name: "Sign up" })).toHaveAttribute(
      "href",
      "/signup/show",
    );
  });

  it("rejects an empty email without requesting a code", async () => {
    render(<LoginPage />);
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter your email.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("threads the Turnstile captchaToken into signInWithPassword when present", async () => {
    signInWithPassword.mockResolvedValue({ error: null });
    render(<LoginPage />);
    fillAndSubmitPassword();
    await waitFor(() => expect(signInWithPassword).toHaveBeenCalled());
    expect(signInWithPassword.mock.calls[0][0].options.captchaToken).toBe(
      "tok-test",
    );
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/dashboard"));
  });

  it("omits captchaToken when the widget is disabled (no site key / local dev)", async () => {
    tokenState.current = null;
    signInWithPassword.mockResolvedValue({ error: null });
    render(<LoginPage />);
    fillAndSubmitPassword();
    await waitFor(() => expect(signInWithPassword).toHaveBeenCalled());
    expect(signInWithPassword.mock.calls[0][0].options).not.toHaveProperty(
      "captchaToken",
    );
  });

  it("resets the widget and shows friendly retry copy on a captcha rejection", async () => {
    signInWithPassword.mockResolvedValue({
      error: { message: "captcha verification process failed" },
    });
    render(<LoginPage />);
    fillAndSubmitPassword();
    await screen.findByText(/couldn't verify you're human/i);
    expect(
      screen.queryByText(/captcha verification process failed/i),
    ).toBeNull();
    expect(mockReset).toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("passes a real credential error through unchanged", async () => {
    signInWithPassword.mockResolvedValue({
      error: { message: "Invalid login credentials" },
    });
    render(<LoginPage />);
    fillAndSubmitPassword();
    await screen.findByText("Invalid login credentials");
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("sends a password login with next=/deals/1 to /deals/1", async () => {
    searchState.current = "next=/deals/1";
    signInWithPassword.mockResolvedValue({ error: null });
    render(<LoginPage />);
    fillAndSubmitPassword();
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/deals/1"));
  });

  it.each(["//evil.example", "/..//evil.example"])(
    "sends a password login with next=%s to /dashboard",
    async (next) => {
      searchState.current = `next=${next}`;
      signInWithPassword.mockResolvedValue({ error: null });
      render(<LoginPage />);
      fillAndSubmitPassword();
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/dashboard"));
    },
  );

  async function verifyCode() {
    fillEmail();
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    fireEvent.change(await screen.findByLabelText("Code"), {
      target: { value: "482913" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  }

  it("pushes /deals/1 when the code login returns that path", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true }) })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, next: "/deals/1" }),
      });
    render(<LoginPage />);
    await verifyCode();
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/deals/1"));
  });

  it.each(["//evil.example", "/..//evil.example"])(
    "pushes /dashboard when the code login returns %s",
    async (next) => {
      fetchMock
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true }) })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ ok: true, next }),
        });
      render(<LoginPage />);
      await verifyCode();
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/dashboard"));
    },
  );
});
