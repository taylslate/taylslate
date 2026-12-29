// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

const { mockPush, mockRefresh, updateUser, clearRecoveryCookie } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
  updateUser: vi.fn(),
  clearRecoveryCookie: vi.fn(async () => {}),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));
vi.mock("next/image", () => ({
  default: () => null,
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { updateUser } }),
}));
vi.mock("@/lib/brand/app-fonts", () => ({
  appDisplayFont: { variable: "font-display-var" },
  appBodyFont: { variable: "font-body-var" },
}));
vi.mock("./actions", () => ({ clearRecoveryCookie }));

import ResetPasswordForm from "./reset-password-form";

function fill(pw: string, confirm: string) {
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: pw } });
  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: confirm },
  });
  fireEvent.click(screen.getByRole("button", { name: /update password/i }));
}

beforeEach(() => {
  mockPush.mockReset();
  mockRefresh.mockReset();
  updateUser.mockReset();
  clearRecoveryCookie.mockClear();
});
afterEach(() => cleanup());

describe("ResetPasswordForm", () => {
  it("uses the navy primary button and no copper or paper hex", () => {
    const { container } = render(<ResetPasswordForm />);
    const submit = screen.getByRole("button", { name: "Update password" });
    expect(submit.className).toContain("bg-[var(--ts-accent)]");
    expect(submit.className).toContain("text-[var(--ts-accent-foreground)]");
    expect(container.innerHTML).not.toContain("#c17a45");
    expect(container.innerHTML).not.toContain("#f2ebe1");
    expect(screen.getByLabelText("New password").className).toContain(
      "border-[var(--ts-ink-muted-on-paper)]",
    );
    expect(screen.getByLabelText("New password").className).toContain(
      "focus:border-[var(--ts-accent)]",
    );
  });

  it("updates the password and redirects to /dashboard", async () => {
    updateUser.mockResolvedValue({ error: null });
    render(<ResetPasswordForm />);
    fill("password1234", "password1234");
    await waitFor(() =>
      expect(updateUser).toHaveBeenCalledWith({ password: "password1234" })
    );
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/dashboard"));
    // Marker retired on success so it can't re-open the form within its TTL.
    expect(clearRecoveryCookie).toHaveBeenCalled();
  });

  it("rejects mismatched passwords without calling updateUser", async () => {
    render(<ResetPasswordForm />);
    fill("password1234", "different9999");
    await screen.findByText(/do not match/i);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("rejects a short password without calling updateUser", async () => {
    render(<ResetPasswordForm />);
    fill("short", "short");
    await screen.findByText(/at least 8 characters/i);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("surfaces an updateUser error and does not redirect", async () => {
    updateUser.mockResolvedValue({ error: { message: "Auth session missing!" } });
    render(<ResetPasswordForm />);
    fill("password1234", "password1234");
    await screen.findByText("Auth session missing!");
    expect(mockPush).not.toHaveBeenCalled();
    expect(clearRecoveryCookie).not.toHaveBeenCalled();
  });
});
