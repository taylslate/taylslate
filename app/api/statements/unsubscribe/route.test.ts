import { describe, expect, it } from "vitest";
import { GET, POST, unsubscribeDecision } from "./route";

describe("statement unsubscribe tokens", () => {
  it("rejects a missing, forged, or expired token", () => {
    expect(unsubscribeDecision(null)).toBe("missing");
    expect(unsubscribeDecision("not-a-token")).toBe("forged");
    const expired = Buffer.from(JSON.stringify({ exp: 1 })).toString("base64url");
    expect(unsubscribeDecision(`${expired}.ignored.signature`)).toBe("expired");
    const future = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 60 })).toString("base64url");
    expect(unsubscribeDecision(`${future}.ignored.signature`)).toBe("rejected");
  });

  it("does not opt anyone out from the public route", async () => {
    const res = await GET(new Request("http://x/api/statements/unsubscribe?token=forged") as never);
    expect(res.status).toBe(400);
    const posted = await POST(
      new Request("http://x/api/statements/unsubscribe", {
        method: "POST",
        body: JSON.stringify({ token: "a.b" }),
      }) as never
    );
    expect(posted.status).toBe(400);
  });
});
