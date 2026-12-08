import { getAuthenticatedUser, getCampaignById } from "@/lib/data/queries";
import { listPublishedSurfacesForViewer } from "@/lib/data/show-surfaces";
import { notFound, redirect } from "next/navigation";
import type { ScoredShowRecord } from "@/lib/data/types";
import { redactScoredShowRecord } from "@/lib/relay/contact-visibility";
import { resolvePlanAudiences } from "@/lib/discovery/plan-audience";
import DirectShowSearch from "./direct-show-search";
import MediaPlanBuilder from "./media-plan-builder";

interface PlanPageProps {
  params: Promise<{ id: string }>;
}

export default async function PlanBuilderPage({ params }: PlanPageProps) {
  const { id } = await params;
  const campaign = await getCampaignById(id);

  if (!campaign) notFound();

  const scoredShows = (campaign.scored_shows ?? []) as ScoredShowRecord[];
  const selectedIds = new Set(campaign.selected_show_ids ?? []);
  const selectedShows = await resolvePlanAudiences(
    scoredShows
      .filter((s) => selectedIds.has(s.podcastId))
      .map((show) => redactScoredShowRecord(show))
  );

  // If the brand hasn't selected any shows yet, send them back to discovery.
  if (selectedShows.length === 0) {
    redirect(`/campaigns/${id}`);
  }

  const viewer = await getAuthenticatedUser();
  const surfacesByShowId = await listPublishedSurfacesForViewer(
    selectedShows.map((show) => show.podcastId),
    viewer?.id ?? null
  );

  return (
    <>
      <DirectShowSearch campaignId={campaign.id} />
      <MediaPlanBuilder
        key={selectedShows.map((show) => show.podcastId).join(",")}
        campaignId={campaign.id}
        campaignName={campaign.name}
        budgetTotal={campaign.budget_total}
        selectedShows={selectedShows}
        initialPlan={campaign.media_plan ?? null}
        surfacesByShowId={surfacesByShowId}
      />
    </>
  );
}
