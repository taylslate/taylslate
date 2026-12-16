import type { Metadata } from "next";
import { MembershipsHome } from "@/components/marketing/memberships/memberships-home";
import { publicMetadata } from "@/lib/marketing/site";

export const metadata: Metadata = publicMetadata("/memberships");

// No cookies, headers, or search params on this page.
export const dynamic = "force-static";

export default function MembershipsPage() {
  return <MembershipsHome />;
}
