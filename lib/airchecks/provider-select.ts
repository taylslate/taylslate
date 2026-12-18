// Pick the aircheck transcript provider for one run.
// Deepgram when DEEPGRAM_API_KEY is set. Otherwise an unconfigured
// provider. A malformed env value counts as missing. This function
// never throws.

import { createDeepgramProvider, type DeepgramEnv } from "./deepgram";
import type { TranscriptionResult, TranscriptProvider } from "./provider";

export type TranscriptSelectionReason = "deepgram" | "none";

export interface TranscriptSelection {
  provider: TranscriptProvider;
  reason: TranscriptSelectionReason;
}

type ProviderEnv = DeepgramEnv;

function readDeepgramKey(env: ProviderEnv | null | undefined): string | null {
  try {
    const raw = env?.DEEPGRAM_API_KEY;
    if (typeof raw !== "string") return null;
    const key = raw.trim();
    return key || null;
  } catch {
    return null;
  }
}

function unconfiguredProvider(): TranscriptProvider {
  return {
    id: "none",
    usdPerMinute: 0,
    isConfigured() {
      return false;
    },
    async transcribe(): Promise<TranscriptionResult> {
      return {
        ok: false,
        reason: "missing_api_key",
        message: "No transcription provider is configured",
      };
    },
  };
}

export function selectTranscriptProvider(
  _now: Date,
  env: ProviderEnv | null | undefined = process.env
): TranscriptSelection {
  try {
    if (readDeepgramKey(env)) {
      return {
        provider: createDeepgramProvider(env),
        reason: "deepgram",
      };
    }
    return { provider: unconfiguredProvider(), reason: "none" };
  } catch {
    return { provider: unconfiguredProvider(), reason: "none" };
  }
}
