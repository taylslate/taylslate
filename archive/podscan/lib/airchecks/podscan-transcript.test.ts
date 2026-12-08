import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { podscanLiveEnabled } from "@/lib/podscan/enabled";
import { lookupPodscanTranscript } from "./podscan-transcript";

const ENCLOSURE = "https://cdn.example.com/ep42.mp3";

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function stubFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>
) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = requestUrl(input);
    if (url.includes("podscan.fm") && !podscanLiveEnabled()) {
      throw new Error("podscan.fm fetch is not allowed when the live lookup is off");
    }
    return handler(url, init);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  delete process.env.PODSCAN_API_KEY;
  delete process.env.PODSCAN_LIVE;
});

afterEach(() => {
  delete process.env.PODSCAN_API_KEY;
  delete process.env.PODSCAN_LIVE;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("lookupPodscanTranscript", () => {
  it("returns an empty hit and does not fetch when the live flag is off", async () => {
    process.env.PODSCAN_API_KEY = "test-key";
    process.env.PODSCAN_LIVE = "off";
    const fetchMock = stubFetch(() => {
      throw new Error("podscan.fm fetch is not allowed when the live lookup is off");
    });

    const hit = await lookupPodscanTranscript(ENCLOSURE);

    expect(hit).toEqual({
      transcript: null,
      audioUrl: null,
      episodeGuid: null,
      error: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns an empty hit and does not fetch when the key is missing", async () => {
    const fetchMock = stubFetch(() => {
      throw new Error("podscan.fm fetch is not allowed when the live lookup is off");
    });

    const hit = await lookupPodscanTranscript(ENCLOSURE);

    expect(hit.error).toBeNull();
    expect(hit.transcript).toBeNull();
    expect(hit.audioUrl).toBeNull();
    expect(hit.episodeGuid).toBeNull();
    expect(hit.error).not.toBe("PODSCAN_API_KEY is not set");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns an empty hit when the key is blank", async () => {
    process.env.PODSCAN_API_KEY = "   ";
    const fetchMock = stubFetch(() => {
      throw new Error("podscan.fm fetch is not allowed when the live lookup is off");
    });

    const hit = await lookupPodscanTranscript(ENCLOSURE);

    expect(hit).toEqual({
      transcript: null,
      audioUrl: null,
      episodeGuid: null,
      error: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([undefined, "on", "1"] as const)(
    "parses the audio URL and guid when the flag is %s",
    async (flag) => {
      process.env.PODSCAN_API_KEY = "test-key";
      if (flag === undefined) delete process.env.PODSCAN_LIVE;
      else process.env.PODSCAN_LIVE = flag;
      const fetchMock = stubFetch((url, init) => {
        expect(url).toContain("podscan.fm");
        expect(url).toContain("exclude_transcript=true");
        expect(decodeURIComponent(url)).toContain(ENCLOSURE);
        expect(init?.headers).toMatchObject({
          Authorization: "Bearer test-key",
          Accept: "application/json",
        });
        return new Response(
          JSON.stringify({
            episodes: [
              {
                transcription: "Host read the mid-roll.",
                episode_audio_url: "https://cdn.example.com/from-lookup.mp3",
                episode_guid: "guid-42",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      });

      const hit = await lookupPodscanTranscript(ENCLOSURE);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(hit.transcript).toBeNull();
      expect(hit.audioUrl).toBe("https://cdn.example.com/from-lookup.mp3");
      expect(hit.episodeGuid).toBe("guid-42");
      expect(hit.error).toBeNull();
      expect(JSON.stringify(hit)).not.toContain("Host read the mid-roll");
    }
  );

  it("uses a neutral sentence when the live lookup returns HTTP failure", async () => {
    process.env.PODSCAN_API_KEY = "test-key";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch(() => {
      return new Response("raw-provider-body", { status: 502 });
    });

    const hit = await lookupPodscanTranscript(ENCLOSURE);

    expect(hit).toEqual({
      transcript: null,
      audioUrl: null,
      episodeGuid: null,
      error: "Episode lookup failed.",
    });
    const serialized = JSON.stringify(hit);
    expect(serialized).not.toContain("Podscan");
    expect(serialized).not.toContain("podscan.fm");
    expect(serialized).not.toContain("PODSCAN_API_KEY");
    expect(serialized).not.toContain("raw-provider-body");
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).toContain("502");
    expect(logged).not.toContain("raw-provider-body");
    expect(logged).not.toContain("test-key");
    expect(logged).not.toContain("podscan.fm");
  });

  it("uses a neutral sentence when the live lookup returns invalid JSON", async () => {
    process.env.PODSCAN_API_KEY = "test-key";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch(() => {
      return new Response("not-json", {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const hit = await lookupPodscanTranscript(ENCLOSURE);

    expect(hit.error).toBe("Episode lookup failed.");
    const serialized = JSON.stringify(hit);
    expect(serialized).not.toContain("Podscan");
    expect(serialized).not.toContain("podscan.fm");
    expect(serialized).not.toContain("PODSCAN_API_KEY");
    expect(serialized).not.toContain("not-json");
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).toContain("invalid_json");
    expect(logged).not.toContain("not-json");
    expect(logged).not.toContain("test-key");
    expect(logged).not.toContain("podscan.fm");
  });
});
