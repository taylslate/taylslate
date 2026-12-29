"use client";

import { useEffect, useState, type ReactNode } from "react";
import { tokens } from "@/lib/brand/tokens";

// Same field classes as auth-shell. Local so this module does not load next/font
// (the pitch page imports it, and Vitest cannot evaluate next/font).
const inputClass =
  "w-full rounded-[var(--ts-radius)] border border-[var(--ts-ink-muted-on-paper)] bg-[var(--ts-paper)] px-3 py-2 text-base text-[var(--ts-ink-on-paper)] placeholder:text-[var(--ts-ink-muted-on-paper)] focus:border-[var(--ts-accent)] focus:outline-none sm:text-sm";
const labelClass =
  "mb-1.5 block text-sm font-medium text-[var(--ts-ink-on-paper)]";
const primaryBtnClass =
  "w-full rounded-[var(--ts-radius)] bg-[var(--ts-accent)] py-2.5 text-sm font-medium text-[var(--ts-accent-foreground)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryBtnClass =
  "w-full rounded-[var(--ts-radius)] border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] py-2.5 text-sm font-medium text-[var(--ts-ink-on-paper)] hover:bg-[var(--ts-canvas)] disabled:cursor-not-allowed disabled:opacity-50";
import { isValidLoginEmail, normalizeLoginEmail } from "@/lib/auth/login-magic";
import { safeRedirectPath } from "@/lib/auth/safe-redirect";
import {
  isSixDigitCode,
  LOGIN_OTP_RESEND_SEC,
  LOGIN_OTP_RESEND_WAIT,
  loginOtpErrorMessage,
  normalizeLoginOtp,
} from "@/lib/auth/login-otp";

interface ShowEmailCodeProps {
  defaultEmail?: string;
  /** Controlled email. Login shares this value with the password form. */
  emailValue?: string;
  onEmailChange?: (email: string) => void;
  /** Pitch token. Present only on show setup, where a new show may be created. */
  outreachToken?: string;
  /**
   * Show self-sign-up (/signup/show only). Sent with the code request so an
   * address with no account is minted a sign-up code. Existing callers leave
   * this unset and send the same body as before.
   */
  intent?: "show_signup";
  nextPath?: string | null;
  onVerified: (nextPath: string) => void;
  /**
   * Replaces the sentence shown after a code request. /login passes its own
   * sentence and sign-up link. The pitch page leaves this unset.
   */
  sentNotice?: ReactNode;
}

export function ShowEmailCode({
  defaultEmail = "",
  emailValue,
  onEmailChange,
  outreachToken,
  intent,
  nextPath,
  onVerified,
  sentNotice,
}: ShowEmailCodeProps) {
  const [uncontrolledEmail, setUncontrolledEmail] = useState(defaultEmail);
  const email = emailValue ?? uncontrolledEmail;
  const setEmail = (value: string) => {
    onEmailChange?.(value);
    if (emailValue === undefined) setUncontrolledEmail(value);
  };
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<"send" | "verify" | null>(null);
  const [cooldown, setCooldown] = useState(0);

  const cooling = cooldown > 0;
  useEffect(() => {
    if (!cooling) return;
    const id = window.setInterval(() => {
      setCooldown((current) => (current <= 1 ? 0 : current - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooling]);

  const requestCode = async () => {
    setError(null);
    const normalized = normalizeLoginEmail(email);
    if (!normalized || !isValidLoginEmail(normalized)) {
      setError("Enter your email.");
      return;
    }
    setSubmitting("send");
    try {
      const res = await fetch("/api/auth/login/otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: normalized,
          outreach_token: outreachToken,
          next: nextPath,
          ...(intent ? { intent } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        retry_after_sec?: number;
      } | null;
      if (res.status === 429) {
        if (data?.error === LOGIN_OTP_RESEND_WAIT && step === "code") {
          const wait =
            typeof data.retry_after_sec === "number" && data.retry_after_sec > 0
              ? data.retry_after_sec
              : LOGIN_OTP_RESEND_SEC;
          setCooldown(Math.min(wait, LOGIN_OTP_RESEND_SEC));
        }
        setError(loginOtpErrorMessage(data?.error, "request"));
        return;
      }
      if (!res.ok) {
        setError(loginOtpErrorMessage(data?.error, "request"));
        return;
      }
      setStep("code");
      setCode("");
      setError(null);
      setCooldown(LOGIN_OTP_RESEND_SEC);
    } catch {
      setError(loginOtpErrorMessage(undefined, "request"));
    } finally {
      setSubmitting(null);
    }
  };

  const verifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const token = normalizeLoginOtp(code);
    if (!isSixDigitCode(token)) {
      setError("Enter the 6-digit code.");
      return;
    }
    setSubmitting("verify");
    try {
      const res = await fetch("/api/auth/login/otp/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: normalizeLoginEmail(email),
          code: token,
          next: nextPath,
          outreach_token: outreachToken,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        next?: string;
      } | null;
      if (!res.ok) {
        setError(loginOtpErrorMessage(data?.error, "verify"));
        return;
      }
      onVerified(
        safeRedirectPath(
          data?.next || "/dashboard",
          safeRedirectPath(nextPath, "/dashboard"),
        ),
      );
    } catch {
      setError(loginOtpErrorMessage(undefined, "verify"));
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div>
      {error ? (
        <p className="mb-4 text-sm text-[var(--ts-ink-on-paper)]" role="alert">
          {error}
        </p>
      ) : null}

      {step === "email" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void requestCode();
          }}
          className="space-y-4"
        >
          <div>
            <label htmlFor="show-otp-email" className={labelClass}>
              Email
            </label>
            <input
              id="show-otp-email"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
              autoComplete="email"
              className={inputClass}
              style={{ borderRadius: tokens.radius }}
              placeholder="you@example.com"
            />
          </div>
          <button
            type="submit"
            disabled={submitting !== null}
            className={primaryBtnClass}
            style={{ borderRadius: tokens.radius }}
          >
            {submitting === "send" ? "Sending…" : "Send code"}
          </button>
        </form>
      ) : (
        <form onSubmit={verifyCode} className="space-y-4">
          {sentNotice ?? (
            <p className="text-sm leading-relaxed text-[var(--ts-ink-muted-on-paper)]">
              If there&apos;s an account for that email, we sent a 6-digit code.
            </p>
          )}
          <div>
            <label htmlFor="show-otp-code" className={labelClass}>
              Code
            </label>
            <input
              id="show-otp-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                setError(null);
              }}
              className={inputClass}
              style={{ borderRadius: tokens.radius }}
              placeholder="6-digit code"
            />
          </div>
          <button
            type="submit"
            disabled={submitting !== null}
            className={primaryBtnClass}
            style={{ borderRadius: tokens.radius }}
          >
            {submitting === "verify" ? "Checking…" : "Sign in"}
          </button>
          <button
            type="button"
            onClick={() => void requestCode()}
            disabled={submitting !== null || cooldown > 0}
            className={secondaryBtnClass}
            style={{ borderRadius: tokens.radius }}
          >
            {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
          </button>
          <button
            type="button"
            onClick={() => {
              setStep("email");
              setCode("");
              setError(null);
              setCooldown(0);
            }}
            className="w-full text-sm text-[var(--ts-accent-text)] hover:underline"
          >
            Use a different email
          </button>
        </form>
      )}
    </div>
  );
}
