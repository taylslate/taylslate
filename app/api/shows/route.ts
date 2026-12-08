import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  getShowsFiltered,
  getAllShows,
  createShow,
  claimShow,
  getUserProfile,
} from "@/lib/data/queries";
import { isShowsAdmin } from "@/lib/shows/can-edit-show";
import {
  attachOwnershipStatus,
  audienceOwnerIdsForCaller,
  fullShowIdsForCaller,
  hasOwnershipStatus,
  ownershipVisibleIds,
  projectShowsForViewer,
  stripOwnershipStatus,
} from "@/lib/shows/public-fields";
import { attachVisibleShowContacts, contactVisibleShowIds } from "@/lib/relay/contact-visibility";
import { verifiedShowIds } from "@/lib/shows/verified-flag";

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const params = request.nextUrl.searchParams;
    const search = params.get("search") ?? undefined;
    const platform = params.get("platform") ?? undefined;
    const category = params.get("category") ?? undefined;
    const minAudience = params.get("min_audience")
      ? parseInt(params.get("min_audience")!, 10)
      : undefined;
    const maxAudience = params.get("max_audience")
      ? parseInt(params.get("max_audience")!, 10)
      : undefined;

    const limitRaw = params.get("limit");
    const limitParsed = limitRaw ? parseInt(limitRaw, 10) : undefined;
    const limit =
      limitParsed != null && Number.isFinite(limitParsed) && limitParsed > 0
        ? Math.min(100, limitParsed)
        : undefined;

    const hasFilters = search || platform || category || minAudience || maxAudience || limit;

    const profile = await getUserProfile(user.id);

    if (profile?.role === "agent") {
      const loaded = await attachOwnershipStatus(
        await getShowsFiltered({
          search,
          platform,
          category,
          min_audience: minAudience,
          max_audience: maxAudience,
          agent_id: user.id,
          limit,
        })
      );
      const contactIds = await contactVisibleShowIds(
        user.id,
        loaded.map((show) => show.id)
      );
      const shows = await attachVisibleShowContacts(loaded, contactIds);
      if (!shows.some((show) => hasOwnershipStatus(show))) return NextResponse.json(shows);
      if (await isShowsAdmin(user.id)) return NextResponse.json(shows);
      return NextResponse.json(stripOwnershipStatus(shows, new Set()));
    }

    // Public fields unless the caller owns the show, has a verified
    // profile tie, or already has a deal on it. Agents returned their
    // own roster above, in full. Signed-out callers are rejected above.
    // A requested limit is still forwarded and still caps at 100.
    const loaded = await attachOwnershipStatus(
      hasFilters
        ? await getShowsFiltered({
            search,
            platform,
            category,
            min_audience: minAudience,
            max_audience: maxAudience,
            limit,
          })
        : await getAllShows()
    );
    const fullIds = await fullShowIdsForCaller(user.id, loaded);
    const ownerIds = await audienceOwnerIdsForCaller(user.id, loaded);
    const contactIds = await contactVisibleShowIds(user.id, [...fullIds]);
    const shows = await attachVisibleShowContacts(loaded, contactIds);
    const projected = projectShowsForViewer(shows, fullIds, contactIds, ownerIds);
    if (!projected.some((show) => hasOwnershipStatus(show))) {
      return NextResponse.json(await withVerified(projected));
    }
    const keep = await ownershipVisibleIds(user.id, shows, await isShowsAdmin(user.id));
    return NextResponse.json(await withVerified(stripOwnershipStatus(projected, keep)));
  } catch (error) {
    console.error("Error fetching shows:", error);
    return NextResponse.json(
      { error: "Failed to fetch shows" },
      { status: 500 }
    );
  }
}

// Brand search reads this boolean. It does not copy ownership_status.
async function withVerified<T extends { id: string }>(
  shows: T[]
): Promise<Array<T & { verified: boolean }>> {
  const verified = await verifiedShowIds(shows.map((show) => show.id));
  return shows.map((show) => ({ ...show, verified: verified.has(show.id) }));
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const profile = await getUserProfile(user.id);
    const admin = await isShowsAdmin(user.id);
    const role = profile?.role as string | undefined;
    if (!admin && role !== "agent") {
      return NextResponse.json(
        { error: "Only agents can create shows" },
        { status: 403 }
      );
    }

    const body = await request.json();

    if (!body.name || !body.platform) {
      return NextResponse.json(
        { error: "name and platform are required" },
        { status: 400 }
      );
    }

    if (!["podcast", "youtube"].includes(body.platform)) {
      return NextResponse.json(
        { error: "platform must be 'podcast' or 'youtube'" },
        { status: 400 }
      );
    }

    // is_verified, is_claimed, and podscan_id are ignored. A non-admin
    // create forces is_discoverable false and sets agent_id to the caller.
    // That row stays out of the catalog until approveRosterLink publishes
    // it, which happens only when the link's agent_id is the show's
    // agent_id. An admin keeps is_discoverable unless the body
    // sets it false, and may pass agent_id. GET /api/shows/[id] still
    // returns a hidden row to the creating agent and to an admin.
    const show = await createShow(
      {
        name: body.name,
        platform: body.platform,
        description: body.description ?? "",
        audience_size: body.audience_size ?? 0,
        rate_card: body.rate_card ?? {},
        categories: body.categories ?? [],
        tags: body.tags ?? [],
        network: body.network,
        contact: body.contact ?? { name: "", email: "", method: "email" },
        ad_formats: body.ad_formats ?? [],
        episode_cadence: body.episode_cadence ?? "weekly",
        min_buy: body.min_buy,
        price_type: body.price_type ?? (body.platform === "youtube" ? "flat_rate" : "cpm"),
        avg_episode_length_min: body.avg_episode_length_min ?? 0,
        current_sponsors: body.current_sponsors ?? [],
        demographics: body.demographics ?? {},
        audience_interests: body.audience_interests ?? [],
        image_url: body.image_url,
        is_discoverable: admin ? body.is_discoverable !== false : false,
        ...(admin
          ? typeof body.agent_id === "string"
            ? { agent_id: body.agent_id }
            : {}
          : { agent_id: user.id }),
      },
      { actor: { userId: user.id, admin } }
    );

    if (!show) {
      return NextResponse.json(
        { error: "Failed to create show" },
        { status: 500 }
      );
    }

    // Auto-create a pending roster link if the signed-in user is an agent.
    if (role === "agent") {
      try {
        await claimShow(show.id, body.commission_rate);
      } catch (claimError) {
        const message =
          claimError instanceof Error ? claimError.message : "Unknown error";
        console.error("Roster link failed after creating show:", message);
        return NextResponse.json(
          {
            error: "Show created, but the roster link failed.",
            show,
          },
          { status: 500 }
        );
      }
    }

    return NextResponse.json(show, { status: 201 });
  } catch (error) {
    console.error("Error creating show:", error);
    return NextResponse.json(
      { error: "Failed to create show" },
      { status: 500 }
    );
  }
}
