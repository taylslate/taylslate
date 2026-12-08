import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getShowById, updateShow } from "@/lib/data/queries";
import type { Show } from "@/lib/data/types";
import { canEditShow, isShowsAdmin, showWritePatch } from "@/lib/shows/can-edit-show";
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

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const loaded = await getShowById(id);
    const [show] = loaded ? await attachOwnershipStatus([loaded]) : [];
    // A missing show is 404. A hidden show (is_discoverable false) is also
    // 404, except for the creating agent (shows.agent_id) and an admin.
    // Other signed-in callers still do not see it. The catalog list stays
    // filtered to discoverable rows.
    if (!show) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 });
    }
    if (show.is_discoverable === false) {
      const creator = Boolean(show.agent_id) && show.agent_id === user.id;
      if (!creator && !(await isShowsAdmin(user.id))) {
        return NextResponse.json({ error: "Show not found" }, { status: 404 });
      }
    }
    const fullIds = await fullShowIdsForCaller(user.id, [show]);
    const ownerIds = await audienceOwnerIdsForCaller(user.id, [show]);
    const contactIds = await contactVisibleShowIds(user.id, [show.id]);
    const [withContact] = await attachVisibleShowContacts([show], contactIds);
    const [projected] = projectShowsForViewer([withContact], fullIds, contactIds, ownerIds);
    if (!hasOwnershipStatus(projected)) {
      return NextResponse.json({ show: projected });
    }
    const keep = await ownershipVisibleIds(user.id, [show], await isShowsAdmin(user.id));
    const [visible] = stripOwnershipStatus([projected], keep);
    return NextResponse.json({ show: visible });
  } catch (error) {
    console.error("Error fetching show:", error);
    return NextResponse.json({ error: "Failed to fetch show" }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    // Verify show exists
    const existing = await getShowById(id);
    if (!existing) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 });
    }

    if (!(await canEditShow(user.id, id))) {
      return NextResponse.json(
        { error: "You don't have permission to edit this show" },
        { status: 403 }
      );
    }

    const body = showWritePatch(
      (await request.json()) as Record<string, unknown>,
      await isShowsAdmin(user.id)
    );

    const show = await updateShow(id, body as Partial<Show>);
    if (!show) {
      return NextResponse.json({ error: "Failed to update show" }, { status: 500 });
    }

    return NextResponse.json({ show });
  } catch (error) {
    console.error("Error updating show:", error);
    return NextResponse.json({ error: "Failed to update show" }, { status: 500 });
  }
}
