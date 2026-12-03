import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/data/queries";
import { getPodscanClientSafe } from "@/lib/podscan";
import { lookupShowByUrl } from "@/lib/podscan/lookup";
import { SHOW_PROFILE_PODSCAN_ID_LABEL } from "@/lib/shows/profile-podscan";

/**
 * Given a raw feed URL or Apple Podcasts link, confirm the show exists in
 * Podscan and return the podcast id. Show name, description, art, categories,
 * episode count, and audience are not returned. The onboarding form saves
 * this payload, and those fields must not be copied onto the profile.
 *
 * Podscan down, rate limited, or a missing API key all return
 * `{ found: false }` with the real error logged server-side.
 * Onboarding should never be blocked by a lookup failure.
 */

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: { url?: string };
  try {
    body = (await request.json()) as { url?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const url = body.url?.trim();
  if (!url) {
    return NextResponse.json({ error: "Missing url" }, { status: 400 });
  }

  const client = getPodscanClientSafe();
  if (!client) {
    console.warn("[show-profile/lookup] Podscan client unavailable, returning found:false");
    return NextResponse.json({ found: false });
  }

  try {
    const podcast = await lookupShowByUrl(client, url);
    if (!podcast) {
      return NextResponse.json({ found: false });
    }
    // The onboarding client saves whatever this object contains. Podscan
    // text, art, categories, episode counts, and audience estimates are
    // not returned, so they are not written onto the profile. podscan_id
    // is a display label. The profile save drops it.
    return NextResponse.json({
      found: true,
      podcast: {
        podscan_id: podcast.podcast_id,
        podscan_id_label: SHOW_PROFILE_PODSCAN_ID_LABEL,
        show_name: null,
        show_description: null,
        show_image_url: null,
        show_categories: [],
        episode_count: null,
        audience_size: null,
      },
    });
  } catch (err) {
    console.error(
      "[show-profile/lookup] Podscan lookup failed, returning found:false:",
      err instanceof Error ? `${err.name}: ${err.message}` : err
    );
    return NextResponse.json({ found: false });
  }
}
