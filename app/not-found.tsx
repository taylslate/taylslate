import { cookies } from "next/headers";
import Link from "next/link";
import { MarketingWordmark } from "@/components/marketing/marketing-chrome";
import { hasAuthSessionCookie } from "@/components/status/session-cookie";
import { primaryButtonClass, StatusScreen } from "@/components/status/status-screen";

export default async function NotFound() {
  const jar = await cookies();
  const signedIn = hasAuthSessionCookie(jar.getAll().map((cookie) => cookie.name));

  return (
    <div className="brand-app">
      <StatusScreen
        heading="Page not found"
        detail="The page you asked for is not here."
        wordmark={<MarketingWordmark />}
        fill
      >
        <Link href={signedIn ? "/dashboard" : "/"} className={primaryButtonClass}>
          {signedIn ? "Back to dashboard" : "Back home"}
        </Link>
      </StatusScreen>
    </div>
  );
}
