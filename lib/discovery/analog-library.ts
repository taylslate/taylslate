import type { AovBucket, CampaignPatternRow } from "@/lib/data/types";
import { retrieveAnalogCampaigns } from "@/lib/discovery/pattern-library-retrieval";

function brandName(row: CampaignPatternRow): string {
  const name = row.product_attributes?.brand_name;
  return typeof name === "string" ? name.trim() : "";
}

/** Brand names the interpretation may cite for this campaign. */
export async function analogLibraryNames(
  pattern: { aov_bucket?: string | null; product_attributes?: Record<string, unknown> | null },
  campaignId: string
): Promise<string[]> {
  const attrs = pattern.product_attributes ?? {};
  const category = typeof attrs.category === "string" ? attrs.category : "";
  const bucket = pattern.aov_bucket;
  if (bucket !== "low" && bucket !== "mid" && bucket !== "high") return [];
  if (!category.trim()) return [];
  const rows = await retrieveAnalogCampaigns({
    aovBucket: bucket as AovBucket,
    category,
    excludeCampaignId: campaignId,
  });
  return rows.map(brandName).filter((name) => name.length > 0);
}
