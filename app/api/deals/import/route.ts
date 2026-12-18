import { NextRequest, NextResponse } from "next/server";
import { IO_EXTRACTION_SYSTEM_PROMPT, IO_EXTRACTION_USER_PROMPT } from "@/lib/prompts/io-extraction";
import { validateIOData, assessImportedIO } from "@/lib/validation/io-validation";
import { callLLMWithFallback } from "@/lib/llm/client";
import { extractPdfText, hasEnoughIoPdfText } from "@/lib/imports/pdf-text";
import { getAuthenticatedUser, getUserProfile } from "@/lib/data/queries";
import {
  detectPastCampaignKind,
  parsePastCampaignFile,
  PastCampaignImportError,
} from "@/lib/imports/past-campaigns";
import { enforceUpload } from "@/lib/security/rate-limit";

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limited = await enforceUpload(request, user.id);
  if (limited) return limited;

  const contentType = request.headers.get("content-type") ?? "";

  // --- PDF Upload Path ---
  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
    }

    const pastCampaignMode =
      formData.get("mode") === "past_campaign" ||
      new URL(request.url).searchParams.get("mode") === "past_campaign";
    if (pastCampaignMode) {
      return handlePastCampaignImport(formData);
    }

    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    if (file.type !== "application/pdf") {
      return NextResponse.json({ error: "Only PDF files are supported" }, { status: 400 });
    }

    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: "File must be under 10MB" }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!process.env.XAI_API_KEY?.trim()) {
      return NextResponse.json(
        {
          error: "PDF extraction is not configured. Please add an XAI_API_KEY environment variable, or use manual entry instead.",
          code: "NO_API_KEY",
        },
        { status: 503 }
      );
    }

    try {
      const extractedData = await extractIoRecord(bytes);

      // Validate and normalize. Defaults are filled so the preview can
      // render, and provenance says which of those values were not in the PDF.
      const validation = validateIOData(extractedData);
      const imported = assessImportedIO(extractedData);

      return NextResponse.json({
        io: imported.io,
        validation,
        provenance: imported.provenance,
        source: "pdf",
      });
    } catch (err) {
      if (err instanceof PastCampaignImportError) {
        return NextResponse.json(
          err.code ? { error: err.message, code: err.code } : { error: err.message },
          { status: err.status }
        );
      }
      return extractionFailed(err);
    }
  }

  // --- Manual Entry Path ---
  if (contentType.includes("application/json")) {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const validation = validateIOData(body);
    const imported = assessImportedIO(body);

    return NextResponse.json({
      io: imported.io,
      validation,
      provenance: imported.provenance,
      source: "manual",
    });
  }

  return NextResponse.json(
    { error: "Unsupported content type" },
    { status: 415 }
  );
}

async function handlePastCampaignImport(formData: FormData) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const profile = await getUserProfile(user.id);
  if (!profile || (profile.role !== "brand" && profile.role !== "agency")) {
    return NextResponse.json(
      { error: "Only brand and agency accounts can import past campaigns" },
      { status: 403 }
    );
  }

  const file = uploadedFile(formData.get("file"));
  if (!file) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  try {
    const kind = detectPastCampaignKind(file);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const drafts = await parsePastCampaignFile(kind, bytes, {
      extractIo: extractIoPdf,
    });
    return NextResponse.json({
      source: "past_campaign",
      source_kind: kind,
      file_name: file.name,
      drafts,
    });
  } catch (err) {
    // PastCampaignImportError messages are fixed product copy (file type,
    // size, row limits, missing API key). They do not wrap database text.
    if (err instanceof PastCampaignImportError) {
      return NextResponse.json(
        err.code ? { error: err.message, code: err.code } : { error: err.message },
        { status: err.status }
      );
    }
    return extractionFailed(err);
  }
}

function extractionFailed(err: unknown): NextResponse {
  const message = err instanceof Error ? err.message : "Unknown error";
  console.error("[deals/import]", message);
  return NextResponse.json({ error: "Extraction failed" }, { status: 500 });
}

function uploadedFile(value: FormDataEntryValue | null): File | null {
  if (!value || typeof value === "string") return null;
  if (typeof value.arrayBuffer !== "function" || typeof value.name !== "string") {
    return null;
  }
  return value;
}

const PDF_EMPTY =
  "This PDF has no extractable text. It may be a scanned image. Enter the insertion order manually.";
const PDF_THIN =
  "This PDF doesn't contain enough readable text to extract an insertion order. It may be a scanned or incomplete file. Enter the insertion order manually.";
const PDF_UNREADABLE =
  "This PDF could not be read. Enter the insertion order manually.";

async function extractIoPdf(bytes: Uint8Array): Promise<Record<string, unknown>> {
  if (!process.env.XAI_API_KEY?.trim()) {
    throw new PastCampaignImportError(
      "PDF extraction is not configured. Add an XAI_API_KEY environment variable, or use manual entry instead.",
      503,
      "NO_API_KEY"
    );
  }
  return extractIoRecord(bytes);
}

async function extractIoRecord(bytes: Uint8Array): Promise<Record<string, unknown>> {
  let pdfText = "";
  try {
    pdfText = (await extractPdfText(bytes)).trim();
  } catch {
    throw new PastCampaignImportError(PDF_UNREADABLE, 422);
  }
  if (!pdfText) {
    throw new PastCampaignImportError(PDF_EMPTY, 422);
  }
  if (!hasEnoughIoPdfText(pdfText)) {
    throw new PastCampaignImportError(PDF_THIN, 422);
  }

  const message = await callLLMWithFallback({
    system: IO_EXTRACTION_SYSTEM_PROMPT,
    userContent: `${pdfText}\n\n${IO_EXTRACTION_USER_PROMPT}`,
    maxTokens: 4096,
  });
  const text = message.text.trim();
  if (!text || message.stopReason === "refusal") {
    throw new PastCampaignImportError("No text response from extraction", 500);
  }

  try {
    return parseExtractionJson(text);
  } catch {
    throw new PastCampaignImportError(
      "Failed to parse extraction results. The PDF may not contain a recognizable IO.",
      422
    );
  }
}

function parseExtractionJson(raw: string): Record<string, unknown> {
  const unfenced = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  return JSON.parse(unfenced) as Record<string, unknown>;
}
