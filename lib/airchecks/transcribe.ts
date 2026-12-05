// Aircheck step 1. Given an IO line id: resolve the episode the line
// already identifies, store a transcript, set status. A fetch or
// transcription failure is written onto the same row and returned.
// This module does not mark the line delivered and does not charge.

import { downloadEpisodeAudio, splitAudioForWhisper } from "./audio";
import type { TranscriptProvider } from "./provider";
import { selectTranscriptProvider } from "./provider-select";
import { lookupPodscanTranscript } from "./podscan-transcript";
import { redactAircheckError } from "./redact";
import { resolveEpisode } from "./resolve-episode";
import {
  findAircheckByLine,
  loadIoLine,
  loadShowRssUrl,
  saveAircheck,
} from "./store";
import {
  activeTranscriptionProvider,
  transcribeWithProvider,
} from "./transcribe-audio";
import type { AircheckRow, AircheckWrite } from "./types";

const MAX_ERROR_CHARS = 2000;
const NO_TRANSCRIPTION =
  "No episode audio URL or transcription provider configured.";
const YOUTUBE_NO_AUDIO = "YouTube line has no episode audio URL.";

export class AircheckLineNotFound extends Error {
  constructor(ioLineItemId: string) {
    super(`IO line item ${ioLineItemId} not found`);
    this.name = "AircheckLineNotFound";
  }
}

function clip(message: string): string {
  const safe = /podscan|PODSCAN_API_KEY/i.test(message)
    ? "Transcription failed."
    : message;
  const trimmed = redactAircheckError(safe).trim();
  if (trimmed.length <= MAX_ERROR_CHARS) return trimmed;
  return trimmed.slice(0, MAX_ERROR_CHARS);
}

async function saveFailure(row: AircheckWrite): Promise<AircheckRow> {
  try {
    return await saveAircheck({ ...row, ready_for_review: false });
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (/ready_for_review|42703|PGRST204/i.test(message)) return await saveAircheck(row);
    throw err;
  }
}

function httpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return value;
  } catch {
    return null;
  }
}

function blankWrite(
  ioLineItemId: string,
  episodeIdentifier: string | null,
  status: AircheckWrite["status"]
): AircheckWrite {
  return {
    io_line_item_id: ioLineItemId,
    episode_identifier: episodeIdentifier,
    audio_url: null,
    transcript_text: null,
    provider: null,
    status,
    error: null,
  };
}

// Manual path only. The cron runner keeps its own cost cap and time budget.
async function transcribeDownloadedAudio(
  audioUrl: string,
  provider: TranscriptProvider
): Promise<string> {
  const downloaded = await downloadEpisodeAudio(audioUrl);
  if (!downloaded.ok) throw new Error(downloaded.error || "Transcription failed.");
  const pieces = splitAudioForWhisper(downloaded.audio.bytes);
  if (!pieces) {
    throw new Error("Episode audio is over 24MB and could not be split.");
  }
  const texts: string[] = [];
  for (const piece of pieces) {
    const result = await provider.transcribe({
      bytes: piece,
      filename: downloaded.audio.filename,
      mimeType: downloaded.audio.mimeType,
    });
    if (!result.ok) throw new Error(result.message || "Transcription failed.");
    if (result.text.trim()) texts.push(result.text.trim());
  }
  const text = texts.join(" ").trim();
  if (!text) throw new Error("Transcript was empty");
  return text;
}

export async function transcribeIoLine(ioLineItemId: string): Promise<AircheckRow> {
  const line = await loadIoLine(ioLineItemId);
  if (!line) throw new AircheckLineNotFound(ioLineItemId);

  const existing = await findAircheckByLine(ioLineItemId);
  if (existing?.status === "transcribed" && existing.transcript_text?.trim()) {
    return existing;
  }

  let episodeIdentifier: string | null = line.episode_url?.trim() || null;
  let audioUrl: string | null = null;
  let provider: string | null = null;

  try {
    await saveAircheck(blankWrite(ioLineItemId, episodeIdentifier, "pending"));

    const rssUrl = await loadShowRssUrl(line.io_id);
    const resolved = await resolveEpisode({
      episodeUrl: episodeIdentifier,
      postDate: line.post_date,
      rssUrl,
    });
    episodeIdentifier = resolved.episodeIdentifier ?? episodeIdentifier;
    audioUrl = resolved.audioUrl;

    const lookupTarget = audioUrl ?? httpUrl(episodeIdentifier);
    let transcript: string | null = null;

    if (lookupTarget) {
      const hit = await lookupPodscanTranscript(lookupTarget);
      if (hit.audioUrl && !audioUrl) audioUrl = hit.audioUrl;
      if (!episodeIdentifier && hit.episodeGuid) {
        episodeIdentifier = hit.episodeGuid;
      }
      if (hit.transcript) {
        transcript = hit.transcript;
        provider = "podscan";
      }
    }

    if (!transcript) {
      if (audioUrl) {
        const selection = selectTranscriptProvider(new Date());
        if (
          selection.reason === "deepgram" ||
          selection.reason === "whisper_fallback"
        ) {
          provider = selection.provider.id;
          transcript = await transcribeDownloadedAudio(audioUrl, selection.provider);
        } else {
          const fallback = activeTranscriptionProvider();
          if (!fallback) throw new Error(NO_TRANSCRIPTION);
          provider = fallback;
          transcript = await transcribeWithProvider(audioUrl, fallback);
        }
      } else if (line.format === "youtube") {
        throw new Error(YOUTUBE_NO_AUDIO);
      } else {
        throw new Error(resolved.note ?? NO_TRANSCRIPTION);
      }
    }

    const text = transcript.trim();
    if (!text) throw new Error("Transcript was empty");

    return await saveAircheck({
      io_line_item_id: ioLineItemId,
      episode_identifier: episodeIdentifier,
      audio_url: audioUrl,
      transcript_text: text,
      provider,
      status: "transcribed",
      error: null,
    });
  } catch (err) {
    const message = clip(err instanceof Error ? err.message : "Aircheck failed");
    try {
      return await saveFailure({
        io_line_item_id: ioLineItemId,
        episode_identifier: episodeIdentifier,
        audio_url: audioUrl,
        transcript_text: null,
        provider,
        status: "failed",
        error: message,
      });
    } catch (saveErr) {
      const saveMessage = saveErr instanceof Error ? saveErr.message : "save failed";
      throw new Error(`${message} (also failed to store aircheck: ${saveMessage})`);
    }
  }
}
