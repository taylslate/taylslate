import { describe, expect, it } from "vitest";
import { selectTranscriptProvider } from "./provider-select";

const NOW = new Date("2026-12-18T00:00:00.000Z");

describe("selectTranscriptProvider", () => {
  it("chooses Deepgram when DEEPGRAM_API_KEY is set", () => {
    const selected = selectTranscriptProvider(NOW, {
      DEEPGRAM_API_KEY: "dg-test",
    });
    expect(selected.reason).toBe("deepgram");
    expect(selected.provider.id).toBe("deepgram-nova-3");
    expect(selected.provider.usdPerMinute).toBe(0.0056);
    expect(selected.provider.isConfigured()).toBe(true);
  });

  it("returns none when DEEPGRAM_API_KEY is missing", () => {
    const selected = selectTranscriptProvider(NOW, {});
    expect(selected.reason).toBe("none");
    expect(selected.provider.id).toBe("none");
    expect(selected.provider.isConfigured()).toBe(false);
  });

  it("treats a whitespace-only or non-string key as missing", () => {
    const blank = selectTranscriptProvider(NOW, {
      DEEPGRAM_API_KEY: " \n ",
    });
    expect(blank.reason).toBe("none");
    expect(blank.provider.isConfigured()).toBe(false);

    const malformed = selectTranscriptProvider(NOW, {
      DEEPGRAM_API_KEY: 123,
    });
    expect(malformed.reason).toBe("none");
    expect(malformed.provider.isConfigured()).toBe(false);
  });

  it("ignores the clock and stays on Deepgram when the key is set", () => {
    for (const now of [new Date("2020-01-01T00:00:00.000Z"), new Date("2030-01-01T00:00:00.000Z")]) {
      const selected = selectTranscriptProvider(now, { DEEPGRAM_API_KEY: "dg-test" });
      expect(selected.reason).toBe("deepgram");
    }
  });

  it("never throws", async () => {
    const throwing = new Proxy(
      {},
      {
        get() {
          throw new Error("malformed env");
        },
      }
    );
    expect(() => selectTranscriptProvider(new Date(Number.NaN), null)).not.toThrow();
    expect(() => selectTranscriptProvider(NOW, throwing)).not.toThrow();
    expect(selectTranscriptProvider(NOW, throwing).reason).toBe("none");
    const none = selectTranscriptProvider(NOW, {});
    await expect(none.provider.transcribe({
      bytes: new Uint8Array([1]),
      filename: "ep.mp3",
      mimeType: "audio/mpeg",
    })).resolves.toMatchObject({ ok: false, reason: "missing_api_key" });
  });
});
