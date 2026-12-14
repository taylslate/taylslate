"use client";

import * as Sentry from "@sentry/nextjs";
import Image from "next/image";
import Link from "next/link";
import { useEffect } from "react";
import { appBodyFont, appDisplayFont } from "@/lib/brand/app-fonts";
import { inkGoldHex } from "@/lib/brand/tokens";

/** .brand-app muted ink. This file renders outside the root layout, so it cannot use that class. */
const MUTED = "#46526a";

const displayFont =
  'var(--font-app-display), Georgia, "Iowan Old Style", serif';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
    if (!dsn) return;
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en" className={`${appDisplayFont.variable} ${appBodyFont.variable}`}>
      <head>
        <title>Taylslate</title>
        <style>{`
          :focus-visible {
            outline: 2px solid ${inkGoldHex.gold};
            outline-offset: 2px;
            border-radius: 8px;
          }
          .ts-crash-button:hover { opacity: 0.9; }
        `}</style>
      </head>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          background: inkGoldHex.canvas,
          color: inkGoldHex.ink,
          fontFamily: "var(--font-app-sans), Figtree, sans-serif",
        }}
      >
        <main
          style={{
            boxSizing: "border-box",
            maxWidth: 512,
            margin: "0 auto",
            minHeight: "100vh",
            padding: "2.5rem 1.5rem",
          }}
        >
          <Link
            href="/"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 10,
              color: inkGoldHex.ink,
              textDecoration: "none",
              fontFamily: displayFont,
              fontWeight: 640,
              letterSpacing: "-0.03em",
              fontSize: 15,
            }}
          >
            <Image src="/mark.png" alt="" width={28} height={28} style={{ width: 28, height: 28 }} />
            taylslate
          </Link>
          <h1
            style={{
              margin: "4rem 0 0",
              fontFamily: displayFont,
              fontWeight: 640,
              letterSpacing: "-0.045em",
              fontSize: "1.875rem",
              lineHeight: 1.15,
              color: inkGoldHex.ink,
            }}
          >
            Something went wrong
          </h1>
          <p style={{ margin: "0.75rem 0 0", fontSize: "0.875rem", lineHeight: 1.5, color: MUTED }}>
            This page did not load.
          </p>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "1rem 1.5rem",
              marginTop: "2rem",
            }}
          >
            <button
              type="button"
              className="ts-crash-button"
              onClick={() => reset()}
              style={{
                appearance: "none",
                border: "none",
                cursor: "pointer",
                background: inkGoldHex.navy,
                color: inkGoldHex.cream,
                borderRadius: 8,
                padding: "0.625rem 1.25rem",
                font: "inherit",
                fontSize: "0.875rem",
                fontWeight: 500,
              }}
            >
              Try again
            </button>
            <Link href="/dashboard" style={{ color: inkGoldHex.ink, fontSize: "0.875rem", fontWeight: 500 }}>
              Back to dashboard
            </Link>
          </div>
        </main>
      </body>
    </html>
  );
}
