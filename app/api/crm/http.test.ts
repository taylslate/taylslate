import { afterEach, describe, expect, it, vi } from "vitest";
import { crmFailure } from "./http";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("crmFailure", () => {
  it("maps PostgREST PGRST116 to 404 Not found", async () => {
    const res = crmFailure({
      code: "PGRST116",
      message: "JSON object requested, multiple (or no) rows returned",
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });

  it("maps the single-row message thrown by the CRM store", async () => {
    const res = crmFailure(new Error("JSON object requested, multiple (or no) rows returned"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });

  it("leaves other errors unchanged", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const missing = crmFailure(new Error("contact not found"));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Contact not found." });

    const note = crmFailure(new Error("note not found"));
    expect(note.status).toBe(404);
    expect(await note.json()).toEqual({ error: "Note not found." });

    const signedOut = crmFailure(new Error("not signed in"));
    expect(signedOut.status).toBe(401);
    expect(await signedOut.json()).toEqual({ error: "Sign in required." });

    const invalid = crmFailure(new Error("name is required"));
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ error: "Name is required." });

    const noteLimit = crmFailure(new Error("note must be between 1 and 2000 characters"));
    expect(noteLimit.status).toBe(400);
    expect(await noteLimit.json()).toEqual({
      error: "Note must be between 1 and 2000 characters.",
    });

    const failed = crmFailure(new Error("connection reset"));
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ error: "CRM request failed." });
  });

  it("does not return a database message that contains a validation phrase", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const leak =
      'null value in column "email" of relation "brand_show_contacts" violates not-null constraint; email must be present';

    try {
      const res = crmFailure(new Error(leak));
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "CRM request failed." });
      const raw = JSON.stringify(body);
      expect(raw).not.toContain(leak);
      expect(raw).not.toContain("brand_show_contacts");
      expect(raw).not.toContain("must be");
      expect(errorSpy).toHaveBeenCalledWith("[crm]", expect.any(Error));
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("does not return a PostgREST message from a plain error object", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const leak = 'duplicate key value violates unique constraint "brand_show_contacts_pkey"';

    try {
      const res = crmFailure({ message: leak, code: "23505" });
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "CRM request failed." });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("23505");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
