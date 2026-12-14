"use client";

import { ErrorRecovery } from "@/components/status/error-recovery";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ErrorRecovery error={error} reset={reset} showWordmark fill branded />;
}
