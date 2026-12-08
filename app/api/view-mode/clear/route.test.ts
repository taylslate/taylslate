import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const cookieStore = { delete: vi.fn() };

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => cookieStore),
}));

vi.mock("@/lib/data/queries", () => ({
  VIEW_AS_COOKIE: "taylslate_view_as",
}));

import { GET } from "./route";

const ORIGIN = "https://www.taylslate.com";

function call(next?: string) {
  const query = next === undefined ? "" : `?next=${encodeURIComponent(next)}`;
  return GET(new NextRequest(`${ORIGIN}/api/view-mode/clear${query}`));
}

function locationOf(res: Response): URL {
  const location = res.headers.get("location");
  expect(location).toBeTruthy();
  return new URL(location as string);
}

beforeEach(() => {
  cookieStore.delete.mockReset();
});

describe("GET /api/view-mode/clear", () => {
  it("keeps a normal next and deletes the view-as cookie", async () => {
    const landed = locationOf(await call("/dashboard"));
    expect(landed.host).toBe("www.taylslate.com");
    expect(landed.pathname).toBe("/dashboard");
    expect(cookieStore.delete).toHaveBeenCalledWith("taylslate_view_as");
  });

  it("keeps /deals/1", async () => {
    const landed = locationOf(await call("/deals/1"));
    expect(landed.host).toBe("www.taylslate.com");
    expect(landed.pathname).toBe("/deals/1");
    expect(cookieStore.delete).toHaveBeenCalledWith("taylslate_view_as");
  });

  it.each(["//evil.example", "/..//evil.example"])(
    "lands on /dashboard for %j and still deletes the cookie",
    async (next) => {
      const landed = locationOf(await call(next));
      expect(landed.host).toBe("www.taylslate.com");
      expect(landed.pathname).toBe("/dashboard");
      expect(cookieStore.delete).toHaveBeenCalledWith("taylslate_view_as");
    },
  );
});
