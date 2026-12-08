// Who may see a surface handle and profile link. Fail closed. Server only.
// Do not import this module from a client component.
// The group key is the catalog show id the page asked for. An aliased
// owner row is masked by that catalog id, not by the private show id.

import { contactVisibleShowIds } from "@/lib/relay/contact-visibility";
import type { SellableSurface } from "@/lib/shows/surfaces";

function maskAll(grouped: Record<string, SellableSurface[]>): Record<string, SellableSurface[]> {
  const out: Record<string, SellableSurface[]> = {};
  for (const key of Object.keys(grouped)) {
    out[key] = grouped[key].map((surface) => ({
      ...surface,
      handle: null,
      profile_url: null,
    }));
  }
  return out;
}

export async function redactSurfaceSocials(
  grouped: Record<string, SellableSurface[]>,
  viewerUserId?: string | null
): Promise<Record<string, SellableSurface[]>> {
  const viewer = typeof viewerUserId === "string" ? viewerUserId.trim() : "";
  if (!viewer) return maskAll(grouped);
  try {
    const visible = await contactVisibleShowIds(viewer, Object.keys(grouped));
    const out: Record<string, SellableSurface[]> = {};
    for (const key of Object.keys(grouped)) {
      const rows = grouped[key];
      out[key] = visible.has(key)
        ? rows.map((surface) => ({ ...surface }))
        : rows.map((surface) => ({ ...surface, handle: null, profile_url: null }));
    }
    return out;
  } catch {
    return maskAll(grouped);
  }
}
