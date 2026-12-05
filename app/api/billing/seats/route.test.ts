import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, changeSeatsByProfileId } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  changeSeatsByProfileId: vi.fn(),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
}));
vi.mock("@/lib/billing/subscription", () => ({
  changeSeatsByProfileId: (...args: unknown[]) => changeSeatsByProfileId(...args),
}));

import { DELETE, POST } from "./route";

const LEAK = 'relation "profiles" does not exist';

function req() {
  return new Request("http://x/api/billing/seats", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ delta: 1 }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
});

async function expectSeatFailure(call: () => Promise<Response>, thrown: unknown, logged: string) {
  changeSeatsByProfileId.mockRejectedValueOnce(thrown);
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await call();
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toEqual({ error: "Seat change failed." });
    expect(JSON.stringify(body)).not.toContain(LEAK);
    expect(JSON.stringify(body)).not.toContain("23505");
    expect(errorSpy).toHaveBeenCalledWith("[billing/seats]", logged);
  } finally {
    errorSpy.mockRestore();
  }
}

describe("POST /api/billing/seats", () => {
  it("returns Seat change failed when adding a seat throws", async () => {
    await expectSeatFailure(() => POST(req() as never), new Error(LEAK), LEAK);
  });

  it("returns Seat change failed when adding a seat throws a non-Error", async () => {
    await expectSeatFailure(
      () => POST(req() as never),
      { message: LEAK, code: "23505" },
      "Unknown error"
    );
  });
});

describe("DELETE /api/billing/seats", () => {
  it("returns Seat change failed when removing a seat throws", async () => {
    await expectSeatFailure(() => DELETE(req() as never), new Error(LEAK), LEAK);
  });

  it("returns Seat change failed when removing a seat throws a non-Error", async () => {
    await expectSeatFailure(
      () => DELETE(req() as never),
      { message: LEAK, code: "23505" },
      "Unknown error"
    );
  });
});
