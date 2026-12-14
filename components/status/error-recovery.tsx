"use client";

import { useEffect } from "react";
import Link from "next/link";
import { MarketingWordmark } from "@/components/marketing/marketing-chrome";
import { primaryButtonClass, quietLinkClass, StatusScreen } from "@/components/status/status-screen";

export function ErrorRecovery({
  error,
  reset,
  showWordmark = false,
  fill = false,
  branded = false,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  showWordmark?: boolean;
  fill?: boolean;
  branded?: boolean;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const screen = (
    <StatusScreen
      heading="Something went wrong"
      detail="This page did not load."
      wordmark={showWordmark ? <MarketingWordmark /> : undefined}
      fill={fill}
    >
      <button type="button" className={primaryButtonClass} onClick={() => reset()}>
        Try again
      </button>
      <Link href="/dashboard" className={quietLinkClass}>
        Back to dashboard
      </Link>
    </StatusScreen>
  );

  if (!branded) return screen;
  return <div className="brand-app">{screen}</div>;
}
